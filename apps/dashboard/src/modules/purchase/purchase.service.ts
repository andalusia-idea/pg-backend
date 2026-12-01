import {
  buildPayinWebhookBody,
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
import { PurchaseCallbackActionDto } from './dto/purchase-callback-action.dto';
import { PurchaseTransactionDto } from './dto/purchase-transaction.dto';

@Injectable()
export class PurchaseService {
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
  ): Promise<Page<PurchaseTransactionDto>> {
    const where: Prisma.PurchaseTransactionWhereInput = {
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
      this.prismaSlave.purchaseTransaction.count({ where }),
      this.prismaSlave.purchaseTransaction.findMany({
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

      return new PurchaseTransactionDto({
        ...item,
        metadata: item.metadata as Record<string, unknown> | null,
        totalFeeCut,
        feeDetails,
      } as unknown as PurchaseTransactionDto);
    });

    return new Page<PurchaseTransactionDto>({ pageable, total, data });
  }

  /**
   * Re-sends a paid purchase's payin notification to the merchant (B9).
   *
   * **Paid purchases only.** `apps/transaction` notifies the merchant of a
   * payment and of nothing else: an expired or failed QR is never sent. A
   * re-send is the same notification again, so any other status is a 409.
   *
   * The body is the one the callback sent. With no fee breakdown, the callback
   * credited and reported the gross, and `netNominal` was never written, so
   * the gross is used here too.
   *
   * Read from the primary, so a purchase a callback has just settled is seen
   * as settled.
   */
  async notifyMerchant(dto: PurchaseCallbackActionDto): Promise<void> {
    const purchase = await this.prismaMaster.purchaseTransaction.findFirst({
      where: { id: dto.purchaseId, deletedAt: null },
      select: {
        id: true,
        merchantId: true,
        systemReference: true,
        merchantReference: true,
        status: true,
        nominal: true,
        netNominal: true,
        paidAt: true,
      },
    });
    if (!purchase) throw ApiError.notFound(`Purchase ${dto.purchaseId}`);

    if (purchase.status !== TransactionStatusEnum.SUCCESS) {
      throw ApiError.conflict(
        `Purchase ${purchase.id} is ${purchase.status}; ` +
          'a merchant is only notified of a paid purchase',
      );
    }

    const feeRows = await this.prismaMaster.purchaseFeeDetail.count({
      where: { purchaseId: purchase.id, deletedAt: null },
    });

    await this.merchantNotification.send({
      kind: MerchantWebhookKind.PAYIN,
      transactionType: TransactionTypeEnum.PURCHASE,
      transactionId: purchase.id,
      merchantId: purchase.merchantId,
      status: purchase.status,
      body: buildPayinWebhookBody({
        systemReference: purchase.systemReference,
        merchantReference: purchase.merchantReference,
        nominal: purchase.nominal,
        netNominal: feeRows > 0 ? purchase.netNominal : purchase.nominal,
        status: purchase.status,
        paidAt: purchase.paidAt,
      }),
    });
  }
}
