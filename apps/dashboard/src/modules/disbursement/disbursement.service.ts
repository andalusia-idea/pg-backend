import {
  buildPayoutWebhookBody,
  TransactionStatusEnum,
  TransactionTypeEnum,
} from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  FilterTransactionDto,
  mapFeeDetails,
  MerchantNotificationService,
  MerchantWebhookKind,
  resolveDateRange,
} from '../transaction-shared';
import { DisbursementCallbackActionDto } from './dto/disbursement-callback-action.dto';
import { DisbursementTransactionDto } from './dto/disbursement-transaction.dto';

/**
 * The statuses `apps/transaction` notifies the merchant of when a payout
 * settles: every final one, success or not. PENDING is never sent.
 */
const NOTIFIED_STATUSES: readonly string[] = [
  TransactionStatusEnum.SUCCESS,
  TransactionStatusEnum.FAILED,
  TransactionStatusEnum.EXPIRED,
  TransactionStatusEnum.CANCELLED,
];

@Injectable()
export class DisbursementService {
  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly merchantNotification: MerchantNotificationService,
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
  ): Promise<Page<DisbursementTransactionDto>> {
    const where: Prisma.DisbursementTransactionWhereInput = {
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
      this.prismaSlave.disbursementTransaction.count({ where }),
      this.prismaSlave.disbursementTransaction.findMany({
        where,
        include: { feeDetails: { where: { deletedAt: null } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
    ]);

    // The row holds Prisma Decimal and Date values where the DTO declares
    // string; the ToMoneyString / ToJakartaISO transforms convert them during
    // serialization, so the cast bridges the pre-serialization shape.
    const data = items.map((item) => {
      const { feeDetails, totalFeeCut } = mapFeeDetails(item.feeDetails);

      return new DisbursementTransactionDto({
        ...item,
        metadata: item.metadata as Record<string, unknown> | null,
        totalFeeCut,
        feeDetails,
      } as unknown as DisbursementTransactionDto);
    });

    return new Page<DisbursementTransactionDto>({ pageable, total, data });
  }

  /**
   * Re-sends a settled payout's notification to the merchant (B9).
   *
   * **Final statuses only.** `apps/transaction` notifies the merchant once a
   * payout settles, whether it succeeded or not, and never while it is
   * PENDING. A re-send is the same notification again, so a PENDING payout is
   * a 409.
   *
   * The body is the one the callback sent: `netNominal` is the amount reserved
   * at create, and `paidAt` is what the callback stored, set only on success.
   *
   * Read from the primary, so a payout a callback has just settled is seen as
   * settled.
   */
  async notifyMerchant(dto: DisbursementCallbackActionDto): Promise<void> {
    const disbursement =
      await this.prismaMaster.disbursementTransaction.findFirst({
        where: { id: dto.disbursementId, deletedAt: null },
        select: {
          id: true,
          merchantId: true,
          systemReference: true,
          merchantReference: true,
          status: true,
          nominal: true,
          netNominal: true,
          bankCode: true,
          accountNumber: true,
          accountHolderName: true,
          paidAt: true,
        },
      });
    if (!disbursement) {
      throw ApiError.notFound(`Disbursement ${dto.disbursementId}`);
    }

    if (!NOTIFIED_STATUSES.includes(disbursement.status)) {
      throw ApiError.conflict(
        `Disbursement ${disbursement.id} is still ${disbursement.status}; ` +
          'the merchant is notified once it is final',
      );
    }

    await this.merchantNotification.send({
      kind: MerchantWebhookKind.PAYOUT,
      transactionType: TransactionTypeEnum.DISBURSEMENT,
      transactionId: disbursement.id,
      merchantId: disbursement.merchantId,
      status: disbursement.status,
      body: buildPayoutWebhookBody({
        systemReference: disbursement.systemReference,
        merchantReference: disbursement.merchantReference,
        nominal: disbursement.nominal,
        netNominal: disbursement.netNominal,
        status: disbursement.status,
        bankCode: disbursement.bankCode,
        accountNumber: disbursement.accountNumber,
        accountHolderName: disbursement.accountHolderName,
        paidAt: disbursement.paidAt,
      }),
    });
  }
}
