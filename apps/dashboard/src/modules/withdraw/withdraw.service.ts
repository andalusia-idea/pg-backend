import {
  BalanceBucketEnum,
  BalanceHolderTypeEnum,
  BalanceService as BalanceLedgerService,
  BalanceReasonEnum,
  BalanceSourceTypeEnum,
} from '@app/balance';
import {
  EWalletEnum,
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
import { ApiError, ApiErrorCode } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  BalanceHolder,
  buildWithdrawCompleted,
  buildWithdrawReleased,
  feeDetailRows,
  FeeDirection,
  FilterTransactionDto,
  generateSystemReference,
  mapFeeDetails,
  MerchantFeeConfig,
  NO_FEE,
  resolveDateRange,
  splitFeeOrThrow,
  TransactionFeeService,
} from '../transaction-shared';
import {
  CreateWithdrawalDto,
  WithdrawPaymentMethod,
} from './dto/create-withdrawal.dto';
import {
  ApproveWithdrawalDto,
  StatusWithdrawalDto,
  WithdrawalApprovalMethod,
} from './dto/status-withdrawal.dto';
import { WithdrawTransactionDto } from './dto/withdraw-transaction.dto';

/** `TransactionAudit.source` for a status an admin set by hand. */
const AUDIT_SOURCE_ADMIN = 'admin';

/** `config.Bank` holds the e-wallets too; a bank withdrawal may not use one. */
const EWALLET_CODES: string[] = Object.values(EWalletEnum);

type WithdrawRow = Prisma.WithdrawTransactionGetPayload<{
  include: { feeDetails: true };
}>;

/**
 * Withdrawals: a merchant or an agent takes money out of its own AVAILABLE
 * balance, and an admin pays it out.
 *
 * - **Create** writes a PENDING row and reserves `netNominal` (the amount plus
 *   fees) from AVAILABLE into RESERVED, in one transaction. A holder that
 *   cannot cover it gets a 422 and no row.
 * - **Approve, MANUAL**: the admin has paid it outside the system. The
 *   reservation is consumed and the fees are credited (`PAYOUT_COMPLETED`).
 * - **Approve, API**: refused. A provider payout from the dashboard is not
 *   built (B7).
 * - **Reject**: the reservation goes back to AVAILABLE, whole
 *   (`PAYOUT_FAILED`).
 *
 * The movements are a disbursement's, with `sourceType: WITHDRAW` and the
 * holder in place of the merchant.
 *
 * **Fees.** Only a merchant's bank withdrawal has configured fees: its
 * TRANSFERBANK / WITHDRAW merchant fee, which routes the provider too. An
 * agent's withdrawal, and any USDT one, carries no fee and records INTERNAL as
 * its provider. The schema has nowhere to configure either one:
 * `MerchantFee` is per merchant, and there is no USDT payment method to hang
 * a base fee on.
 */
@Injectable()
export class WithdrawService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly fees: TransactionFeeService,
    private readonly ledger: BalanceLedgerService,
  ) {}

  /**
   * @param holderIds The caller's scope from
   *   `CallerScopeService.withdrawHolderIdsForList`, already narrowed by
   *   `filter.merchantId`. `undefined` means no restriction; an empty array
   *   means nothing, and still has to be applied.
   */
  async findAll(
    pageable: Pageable,
    filter: FilterTransactionDto,
    holderIds?: number[],
  ): Promise<Page<WithdrawTransactionDto>> {
    const where: Prisma.WithdrawTransactionWhereInput = {
      deletedAt: null,
      createdAt: resolveDateRange(filter.from, filter.to),
    };

    // WithdrawTransaction has no merchantId; the holder is userId + userRole,
    // so the shared `merchantId` filter - folded into holderIds by the
    // controller - maps onto userId here.
    if (holderIds) where.userId = { in: holderIds };
    if (filter.providerName) where.providerName = filter.providerName;
    if (filter.paymentMethodName) {
      where.paymentMethodName = filter.paymentMethodName;
    }
    if (filter.status) where.status = filter.status;

    const { skip, take } = paging(pageable);

    const [total, items] = await this.prismaSlave.$transaction([
      this.prismaSlave.withdrawTransaction.count({ where }),
      this.prismaSlave.withdrawTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    const data = items.map((item) => this.toDto(item));

    return new Page<WithdrawTransactionDto>({ pageable, total, data });
  }

  /**
   * Withdraw from the caller's own available balance.
   *
   * The row and the reservation commit together or not at all. `reserve()`
   * checks and locks the balance in one statement, so two withdrawals for
   * more than the balance cannot both pass.
   */
  async create(
    authInfo: AuthInfoDto,
    dto: CreateWithdrawalDto,
  ): Promise<WithdrawTransactionDto> {
    const holder = this.holderOfCaller(authInfo);
    const isUsdt = dto.paymentMethodName === WithdrawPaymentMethod.USDT;

    if (isUsdt) {
      this.assertNoBankDetails(dto);
    } else {
      await this.assertBankExists(dto.bankCode!);
    }

    const config = await this.feeConfig(holder, dto.paymentMethodName);
    const split = splitFeeOrThrow({
      nominal: dto.nominal,
      direction: FeeDirection.ADDED,
      provider: config.provider,
      internal: config.internal,
      agent: config.agent,
      shareholders: config.shareholders,
    });

    const row = await this.prismaMaster.$transaction(async (tx) => {
      const created = await tx.withdrawTransaction.create({
        data: {
          userId: holder.holderId,
          userRole: authInfo.role,
          systemReference: generateSystemReference({
            userId: holder.holderId,
            transactionType: TransactionTypeEnum.WITHDRAW,
            paymentMethodName: dto.paymentMethodName,
            providerName: config.providerName,
          }),
          providerName: config.providerName,
          paymentMethodName: dto.paymentMethodName,
          nominal: split.nominal.toFixed(2),
          netNominal: split.netNominal.toFixed(2),
          accountHolderName: isUsdt ? null : (dto.accountHolderName ?? null),
          accountNumber: isUsdt ? null : dto.accountNumber!,
          bankCode: isUsdt ? null : dto.bankCode!,
          status: TransactionStatusEnum.PENDING,
          feeDetails: {
            create: feeDetailRows(split, authInfo.userId),
          },
        },
        include: { feeDetails: true },
      });

      const reserved = await this.ledger.reserve(tx, {
        ...holder,
        amount: split.netNominal,
        sourceType: BalanceSourceTypeEnum.WITHDRAW,
        sourceId: created.id,
        createdBy: authInfo.userId,
      });

      // Throwing rolls the row back with it, so a holder who cannot afford
      // the withdrawal is left with no transaction rather than a PENDING one
      // nobody will ever settle.
      if (!reserved.ok) {
        throw ApiError.unprocessable(
          `Insufficient available balance: this withdrawal needs ${split.netNominal.toFixed(2)}, including fees`,
          ApiErrorCode.INSUFFICIENT_BALANCE,
        );
      }

      return created;
    });

    return this.toDto(row);
  }

  /**
   * Approve a PENDING withdrawal the admin has paid by hand: mark it SUCCESS,
   * consume the reservation and credit the fees, in one transaction.
   *
   * Exactly once, by the same conditional update as a top-up's approval, with
   * the ledger's unique key behind it.
   */
  async approve(
    authInfo: AuthInfoDto,
    dto: ApproveWithdrawalDto,
  ): Promise<void> {
    if (dto.approvalMethod === WithdrawalApprovalMethod.API) {
      throw ApiError.unprocessable(
        'Approval via API is not available yet. Pay the withdrawal outside the system, then approve it manually.',
        ApiErrorCode.NOT_IMPLEMENTED,
      );
    }

    await this.prismaMaster.$transaction(async (tx) => {
      const now = new Date();
      const row = await this.claimPending(tx, dto.withdrawalId, 'approve', {
        status: TransactionStatusEnum.SUCCESS,
        paidAt: now,
        // Nothing settles a withdrawal later: the money left when the admin
        // paid it.
        settlementAt: now,
        // Nothing writes `additionalInfo` before approval, so this sets it
        // rather than merging into it.
        additionalInfo: { approvalMethod: dto.approvalMethod },
      });
      const holder = holderOfRow(row);
      await this.assertReserved(tx, row, holder);

      await this.ledger.post(
        tx,
        buildWithdrawCompleted({
          withdrawId: row.id,
          holder,
          netNominal: new Decimal(row.netNominal.toString()),
          feeDetails: row.feeDetails,
          createdBy: authInfo.userId,
        }),
      );

      await this.audit(tx, row.id, TransactionStatusEnum.SUCCESS);
    });
  }

  /**
   * Reject a PENDING withdrawal: mark it CANCELLED and give the reservation
   * back to AVAILABLE, in one transaction.
   */
  async reject(authInfo: AuthInfoDto, dto: StatusWithdrawalDto): Promise<void> {
    await this.prismaMaster.$transaction(async (tx) => {
      const row = await this.claimPending(tx, dto.withdrawalId, 'reject', {
        status: TransactionStatusEnum.CANCELLED,
      });
      const holder = holderOfRow(row);
      await this.assertReserved(tx, row, holder);

      await this.ledger.post(
        tx,
        buildWithdrawReleased({
          withdrawId: row.id,
          holder,
          netNominal: new Decimal(row.netNominal.toString()),
          createdBy: authInfo.userId,
        }),
      );

      await this.audit(tx, row.id, TransactionStatusEnum.CANCELLED);
    });
  }

  /**
   * The caller as a balance holder. `RolesGuard` lets SUPER_ADMIN through
   * every route, and an admin has no balance of its own to withdraw.
   */
  private holderOfCaller(authInfo: AuthInfoDto): BalanceHolder {
    if (authInfo.role === ROLE.MERCHANT) {
      return {
        holderType: BalanceHolderTypeEnum.MERCHANT,
        holderId: authInfo.userId,
      };
    }
    if (authInfo.role === ROLE.AGENT) {
      return {
        holderType: BalanceHolderTypeEnum.AGENT,
        holderId: authInfo.userId,
      };
    }
    throw ApiError.forbidden('Only a merchant or an agent can withdraw');
  }

  /** The merchant's configured fee for a bank withdrawal; no fee otherwise. */
  private async feeConfig(
    holder: BalanceHolder,
    paymentMethodName: WithdrawPaymentMethod,
  ): Promise<MerchantFeeConfig> {
    if (
      holder.holderType === BalanceHolderTypeEnum.MERCHANT &&
      paymentMethodName === WithdrawPaymentMethod.TRANSFERBANK
    ) {
      return this.fees.findMerchantFeeConfig({
        merchantId: holder.holderId,
        transactionType: TransactionTypeEnumConfig.WITHDRAW,
        paymentMethodName,
      });
    }

    return {
      providerName: ProviderNameEnum.INTERNAL,
      paymentMethodName,
      provider: NO_FEE,
      internal: NO_FEE,
      agent: NO_FEE,
      shareholders: [],
    };
  }

  /** A USDT withdrawal has no bank destination; refuse one that names it. */
  private assertNoBankDetails(dto: CreateWithdrawalDto): void {
    const sent = (
      ['bankCode', 'accountNumber', 'accountHolderName'] as const
    ).filter((field) => dto[field] !== undefined && dto[field] !== null);

    if (sent.length > 0) {
      throw ApiError.validationFailed(
        Object.fromEntries(
          sent.map((field) => [field, `${field} is not used for USDT`]),
        ),
      );
    }
  }

  /** A live `config.Bank` row that is a bank, not one of the e-wallets. */
  private async assertBankExists(bankCode: string): Promise<void> {
    const bank = EWALLET_CODES.includes(bankCode)
      ? null
      : await this.prismaMaster.bank.findFirst({
          where: { code: bankCode, deletedAt: null },
          select: { code: true },
        });

    if (!bank) {
      throw ApiError.validationFailed({
        bankCode: `${bankCode} is not a bank code from common/div?div=BANK`,
      });
    }
  }

  /**
   * Move a withdrawal out of PENDING, or say why it cannot be: 404 when there
   * is no such withdrawal, 409 when it has already left PENDING.
   */
  private async claimPending(
    tx: Prisma.TransactionClient,
    withdrawId: number,
    action: 'approve' | 'reject',
    data: Prisma.WithdrawTransactionUpdateManyMutationInput,
  ): Promise<WithdrawRow> {
    const { count } = await tx.withdrawTransaction.updateMany({
      where: {
        id: withdrawId,
        status: TransactionStatusEnum.PENDING,
        deletedAt: null,
      },
      data,
    });

    const row = await tx.withdrawTransaction.findFirst({
      where: { id: withdrawId, deletedAt: null },
      include: { feeDetails: { where: { deletedAt: null } } },
    });

    if (!row) throw ApiError.notFound('Withdrawal');

    if (count === 0) {
      throw ApiError.conflict(
        `Withdrawal ${withdrawId} is ${row.status}; only a PENDING withdrawal can be ${action === 'approve' ? 'approved' : 'rejected'}`,
      );
    }

    return row;
  }

  /**
   * Refuse to settle a withdrawal whose money was never reserved.
   *
   * Every withdrawal `create()` writes holds a reservation. One written any
   * other way - a row from before this flow existed - does not, and
   * completing or releasing it would take money out of RESERVED that was
   * never put there. That needs a balance adjustment by someone who knows
   * what happened, not this button.
   */
  private async assertReserved(
    tx: Prisma.TransactionClient,
    row: WithdrawRow,
    holder: BalanceHolder,
  ): Promise<void> {
    const reservation = await tx.balanceEntry.findFirst({
      where: {
        ...holder,
        bucket: BalanceBucketEnum.RESERVED,
        reason: BalanceReasonEnum.PAYOUT_RESERVED,
        sourceType: BalanceSourceTypeEnum.WITHDRAW,
        sourceId: row.id,
      },
      select: { id: true },
    });

    if (!reservation) {
      throw ApiError.conflict(
        `Withdrawal ${row.id} has no balance reservation, so it cannot be settled here. Correct it with a balance adjustment.`,
      );
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    withdrawId: number,
    newStatus: TransactionStatusEnum,
  ): Promise<void> {
    await tx.transactionAudit.create({
      data: {
        transactionId: withdrawId,
        transactionType: TransactionTypeEnum.WITHDRAW,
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
  private toDto(row: WithdrawRow): WithdrawTransactionDto {
    const { feeDetails, totalFeeCut } = mapFeeDetails(row.feeDetails);

    return new WithdrawTransactionDto({
      ...row,
      metadata: row.metadata as Record<string, unknown> | null,
      totalFeeCut,
      feeDetails,
    } as unknown as WithdrawTransactionDto);
  }
}

/** The holder a withdrawal row belongs to, from its `userId` + `userRole`. */
function holderOfRow(row: { id: number; userId: number; userRole: string }) {
  if (row.userRole === ROLE.MERCHANT) {
    return {
      holderType: BalanceHolderTypeEnum.MERCHANT,
      holderId: row.userId,
    } satisfies BalanceHolder;
  }
  if (row.userRole === ROLE.AGENT) {
    return {
      holderType: BalanceHolderTypeEnum.AGENT,
      holderId: row.userId,
    } satisfies BalanceHolder;
  }
  // A data defect, not a request error: no path writes another role.
  throw new Error(
    `Withdrawal ${row.id} has holder role ${row.userRole}, which holds no balance`,
  );
}
