import { BalanceService as BalanceLedgerService } from '@app/balance';
import {
  PaymentMethodNameEnum,
  ProviderNameEnum,
  TransactionTypeEnum,
} from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import {
  Prisma,
  PrismaClient,
  TransactionStatusEnum,
  TransactionTypeEnumConfig,
} from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { ROLE } from '../../auth/auth.constant';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { ApiError } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  buildTopupApproved,
  feeDetailRows,
  FeeDirection,
  FilterTransactionDto,
  generateSystemReference,
  mapFeeDetails,
  resolveDateRange,
  splitFeeOrThrow,
  TransactionFeeService,
} from '../transaction-shared';
import { CreateTopupDto } from './dto/create-topup.dto';
import { StatusTopupDto } from './dto/status-topup.dto';
import { TopupTransactionDto } from './dto/topup-transaction.dto';

/** `TransactionAudit.source` for a status an admin set by hand. */
const AUDIT_SOURCE_ADMIN = 'admin';

type TopupRow = Prisma.TopUpTransactionGetPayload<{
  include: { feeDetails: true };
}>;

/**
 * Top-ups: a merchant pays money into the house's bank account, outside the
 * system, and asks for it to be added to its balance; an admin checks the
 * receipt and approves or rejects.
 *
 * - **Create** writes a PENDING row and its fee rows. No money moves: nothing
 *   has been verified yet.
 * - **Approve** credits the merchant's AVAILABLE balance its net, and the house
 *   and agents their cuts (`TOPUP_APPROVED`).
 * - **Reject** only sets the status. A top-up moves no money until it is
 *   approved, so there is nothing to reverse.
 *
 * Top-ups always route to INTERNAL / TRANSFERBANK: the house is the only
 * provider that can fund one (`common/div?div=PROVIDER_TOPUP`).
 */
@Injectable()
export class TopupService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly fees: TransactionFeeService,
    private readonly ledger: BalanceLedgerService,
  ) {}

  /**
   * @param merchantIds The caller's scope from
   *   `CallerScopeService.merchantIdsForList`, already narrowed by
   *   `filter.merchantId`. `undefined` means no restriction; an empty array
   *   means nothing, and still has to be applied.
   */
  async findAll(
    pageable: Pageable,
    filter: FilterTransactionDto,
    merchantIds?: number[],
  ): Promise<Page<TopupTransactionDto>> {
    const where: Prisma.TopUpTransactionWhereInput = {
      deletedAt: null,
      createdAt: resolveDateRange(filter.from, filter.to),
    };

    if (merchantIds) where.merchantId = { in: merchantIds };
    if (filter.providerName) where.providerName = filter.providerName;
    if (filter.paymentMethodName) {
      where.paymentMethodName = filter.paymentMethodName;
    }
    if (filter.status) where.status = filter.status;

    const { skip, take } = paging(pageable);

    const [total, items] = await this.prismaSlave.$transaction([
      this.prismaSlave.topUpTransaction.count({ where }),
      this.prismaSlave.topUpTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    const data = items.map((item) => this.toDto(item));

    return new Page<TopupTransactionDto>({ pageable, total, data });
  }

  /**
   * Request a top-up of the caller's own merchant balance.
   *
   * The fee is the merchant's INTERNAL / TRANSFERBANK / TOPUP fee, deducted
   * from `nominal`. With none configured this is a 422 naming the rail, not a
   * zero fee (`TransactionFeeService`).
   */
  async create(
    authInfo: AuthInfoDto,
    dto: CreateTopupDto,
  ): Promise<TopupTransactionDto> {
    // RolesGuard lets SUPER_ADMIN through every route, and an admin has no
    // merchant balance of its own to top up.
    if (authInfo.role !== ROLE.MERCHANT) {
      throw ApiError.forbidden('Only a merchant can request a top-up');
    }

    const merchantId = authInfo.userId;
    const providerName = ProviderNameEnum.INTERNAL;
    const paymentMethodName = PaymentMethodNameEnum.TRANSFERBANK;

    const config = await this.fees.findMerchantFeeConfig({
      merchantId,
      transactionType: TransactionTypeEnumConfig.TOPUP,
      paymentMethodName,
      providerName,
    });

    const split = splitFeeOrThrow({
      nominal: dto.nominal,
      direction: FeeDirection.DEDUCTED,
      provider: config.provider,
      internal: config.internal,
      agent: config.agent,
      shareholders: config.shareholders,
    });

    const row = await this.prismaMaster.topUpTransaction.create({
      data: {
        merchantId,
        systemReference: generateSystemReference({
          userId: merchantId,
          transactionType: TransactionTypeEnum.TOPUP,
          paymentMethodName,
          providerName,
        }),
        providerName,
        paymentMethodName,
        nominal: split.nominal.toFixed(2),
        netNominal: split.netNominal.toFixed(2),
        status: TransactionStatusEnum.PENDING,
        receiptImage: dto.receiptImage ?? '',
        feeDetails: {
          create: feeDetailRows(split, authInfo.userId),
        },
      },
      include: { feeDetails: true },
    });

    return this.toDto(row);
  }

  /**
   * Approve a PENDING top-up: mark it SUCCESS and credit the balances, in one
   * transaction.
   *
   * Exactly once. The status change is a conditional update
   * (`WHERE status = PENDING`), so of two concurrent approvals one waits on the
   * other's row lock and then finds nothing left to update - a 409. The
   * ledger's unique key on `(holder, bucket, reason, source)` is a second
   * guard behind it.
   */
  async approve(authInfo: AuthInfoDto, dto: StatusTopupDto): Promise<void> {
    await this.prismaMaster.$transaction(async (tx) => {
      const now = new Date();
      const row = await this.claimPending(tx, dto.topupId, 'approve', {
        status: TransactionStatusEnum.SUCCESS,
        paidAt: now,
        // Credited straight to AVAILABLE, so it is settled the moment it is
        // approved.
        settlementAt: now,
      });

      await this.ledger.post(
        tx,
        buildTopupApproved({
          topupId: row.id,
          merchantId: row.merchantId,
          netNominal: new Decimal(row.netNominal.toString()),
          feeDetails: row.feeDetails,
          createdBy: authInfo.userId,
        }),
      );

      await this.audit(tx, row.id, TransactionStatusEnum.SUCCESS);
    });
  }

  /** Reject a PENDING top-up. Status only: no money had moved. */
  async reject(dto: StatusTopupDto): Promise<void> {
    await this.prismaMaster.$transaction(async (tx) => {
      const row = await this.claimPending(tx, dto.topupId, 'reject', {
        status: TransactionStatusEnum.CANCELLED,
      });

      await this.audit(tx, row.id, TransactionStatusEnum.CANCELLED);
    });
  }

  /**
   * Move a top-up out of PENDING, or say why it cannot be: 404 when there is no
   * such top-up, 409 when it has already left PENDING.
   */
  private async claimPending(
    tx: Prisma.TransactionClient,
    topupId: number,
    action: 'approve' | 'reject',
    data: Prisma.TopUpTransactionUpdateManyMutationInput,
  ): Promise<TopupRow> {
    const { count } = await tx.topUpTransaction.updateMany({
      where: {
        id: topupId,
        status: TransactionStatusEnum.PENDING,
        deletedAt: null,
      },
      data,
    });

    const row = await tx.topUpTransaction.findFirst({
      where: { id: topupId, deletedAt: null },
      include: { feeDetails: { where: { deletedAt: null } } },
    });

    if (!row) throw ApiError.notFound('Top-up');

    if (count === 0) {
      throw ApiError.conflict(
        `Top-up ${topupId} is ${row.status}; only a PENDING top-up can be ${action === 'approve' ? 'approved' : 'rejected'}`,
      );
    }

    return row;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    topupId: number,
    newStatus: TransactionStatusEnum,
  ): Promise<void> {
    await tx.transactionAudit.create({
      data: {
        transactionId: topupId,
        transactionType: TransactionTypeEnum.TOPUP,
        oldStatus: TransactionStatusEnum.PENDING,
        newStatus,
        source: AUDIT_SOURCE_ADMIN,
      },
    });
  }

  /**
   * The row holds Prisma Decimal and Date values where the DTO declares
   * string; the ToMoneyString / ToJakartaISO transforms convert them during
   * serialization, so the cast bridges the pre-serialization shape.
   */
  private toDto(row: TopupRow): TopupTransactionDto {
    const { feeDetails, totalFeeCut } = mapFeeDetails(row.feeDetails);

    return new TopupTransactionDto({
      ...row,
      totalFeeCut,
      feeDetails,
    } as unknown as TopupTransactionDto);
  }
}
