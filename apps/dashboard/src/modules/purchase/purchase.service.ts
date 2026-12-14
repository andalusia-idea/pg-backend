import {
  BalanceService as BalanceLedgerService,
  buildPayinCaptured,
} from '@app/balance';
import {
  buildPayinWebhookBody,
  calculatePurchaseFee,
  FeeCalculationResultDto,
  purchaseFeeDetailRows,
  TransactionStatusEnum,
  TransactionTypeEnum,
} from '@app/microservice';
import {
  PRISMA_MASTER_PROVIDER_KEY,
  PRISMA_SLAVE_PROVIDER_KEY,
} from '@app/prisma';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { mapStoredPurchaseCallback } from 'apps/transaction/src/upstream/stored-callback';
import Decimal from 'decimal.js';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import {
  ApiError,
  ApiErrorCode,
  ResponseException,
} from '../../shared/exception';
import { Page, Pageable, paging } from '../../shared/pagination';
import {
  AppliedCallbackDto,
  AUDIT_SOURCE_RESEND_CALLBACK,
  callbackNotFinal,
  callbackNotReplayable,
  callbackReplayRecord,
  FilterTransactionDto,
  latestStoredCallback,
  mapFeeDetails,
  MerchantNotificationOutcomeDto,
  MerchantNotificationService,
  MerchantWebhookKind,
  resolveDateRange,
} from '../transaction-shared';
import {
  PurchaseCallbackActionDto,
  ResendPurchaseCallbackResultDto,
} from './dto/purchase-callback-action.dto';
import { PurchaseTransactionDto } from './dto/purchase-transaction.dto';

@Injectable()
export class PurchaseService {
  private readonly logger = new Logger(PurchaseService.name);

  constructor(
    @Inject(PRISMA_SLAVE_PROVIDER_KEY)
    private readonly prismaSlave: PrismaClient,
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly merchantNotification: MerchantNotificationService,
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
    const data = items.map((item) => toDto(item));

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

  /**
   * Re-apply the provider's last callback to a purchase still PENDING (B9).
   *
   * For a purchase whose final callback was logged but never settled it: the
   * processing failed after `apps/transaction` logged the callback (a fee
   * lookup or a database error, say), and the provider's retries failed too.
   * The callback is read back from `WebhookLog`, mapped by the provider's own
   * mapper from `apps/transaction` (`mapStoredPurchaseCallback`), and applied
   * the way the live callback applies it:
   * - the status and `paidAt` the callback carries;
   * - on SUCCESS, the fee split from `calculatePurchaseFee`, the calculation
   *   `apps/config` answers the live callback with, read from the same rows;
   *   the fee rows from `purchaseFeeDetailRows`, and `PAYIN_CAPTURED` from
   *   `buildPayinCaptured`, the builders `apps/transaction` uses;
   * - a `TransactionAudit` row (`admin:resend-callback`), and the callback
   *   plus who replayed it in `metadata`;
   * - then, on SUCCESS, the merchant's payin notification, after the commit,
   *   never undoing the replay if it fails.
   *
   * **One difference from the live path, on purpose:** when the merchant's fee
   * isn't configured, the live callback still records the payment, crediting
   * the gross with no fee rows, which settlement then never claims. A replay
   * refuses instead (422 `FEE_NOT_CONFIGURED`), so the admin fixes the fee and
   * replays once, rather than creating a purchase that can't settle.
   *
   * **What it refuses, changing nothing:** an unknown purchase (404); one no
   * longer PENDING (409); one with no logged callback, or whose callback can't
   * be read, names another purchase, or isn't final (422). Exactly once: the
   * write is conditional on PENDING, and the ledger's unique key refuses a
   * second `PAYIN_CAPTURED` for the same purchase.
   */
  async resendCallback(
    authInfo: AuthInfoDto,
    dto: PurchaseCallbackActionDto,
  ): Promise<ResendPurchaseCallbackResultDto> {
    const purchase = await this.prismaMaster.purchaseTransaction.findFirst({
      where: { id: dto.purchaseId, deletedAt: null },
      select: {
        id: true,
        merchantId: true,
        status: true,
        providerName: true,
        paymentMethodName: true,
        providerReference: true,
        nominal: true,
      },
    });
    if (!purchase) throw ApiError.notFound(`Purchase ${dto.purchaseId}`);

    const label = `purchase ${purchase.id}`;
    if (purchase.status !== TransactionStatusEnum.PENDING) {
      throw ApiError.conflict(
        `Purchase ${purchase.id} is ${purchase.status}; only a PENDING purchase's callback can be re-applied`,
      );
    }

    const stored = await latestStoredCallback(
      this.prismaMaster,
      TransactionTypeEnum.PURCHASE,
      { id: purchase.id, label },
    );

    const mapped = mapStoredPurchaseCallback(
      purchase.providerName,
      stored.payload,
    );
    if (!mapped.accepted) callbackNotReplayable(label, stored, mapped.reason);

    const { webhook } = mapped;
    if (webhook.providerReference !== purchase.providerReference) {
      callbackNotReplayable(
        label,
        stored,
        `it names ${webhook.providerReference}, not this purchase's ${purchase.providerReference ?? '(none)'}`,
      );
    }
    if (!TERMINAL_STATUSES.includes(webhook.status)) {
      callbackNotFinal(label, stored, webhook.status);
    }

    const isPaid = webhook.status === TransactionStatusEnum.SUCCESS;
    const fee = isPaid ? await this.purchaseFee(purchase) : null;
    const replayedAt = new Date();

    const row = await this.prismaMaster.$transaction(async (tx) => {
      const current = await tx.purchaseTransaction.findFirstOrThrow({
        where: { id: purchase.id },
        select: { metadata: true },
      });

      const { count } = await tx.purchaseTransaction.updateMany({
        where: {
          id: purchase.id,
          status: TransactionStatusEnum.PENDING,
          deletedAt: null,
        },
        data: {
          status: webhook.status,
          // Null unless the provider says money arrived, as the callback has it.
          paidAt: webhook.paidAt,
          ...(fee
            ? { netNominal: new Decimal(fee.merchantFee.netNominal) }
            : {}),
          metadata: mergeMetadata(current.metadata, {
            ...webhook.metadata,
            ...callbackReplayRecord(stored, authInfo.userId, replayedAt),
          }),
        },
      });
      if (count === 0) {
        const now = await tx.purchaseTransaction.findFirst({
          where: { id: purchase.id },
          select: { status: true },
        });
        throw ApiError.conflict(
          `Purchase ${purchase.id} is ${now?.status ?? 'gone'}; only a PENDING purchase's callback can be re-applied`,
        );
      }

      if (fee) {
        await tx.purchaseFeeDetail.createMany({
          data: purchaseFeeDetailRows(fee, authInfo.userId).map((feeRow) => ({
            ...feeRow,
            purchaseId: purchase.id,
          })),
        });

        const movement = buildPayinCaptured({
          purchaseId: purchase.id,
          merchantId: purchase.merchantId,
          grossNominal: purchase.nominal,
          fee,
          createdBy: authInfo.userId,
        });
        // Every share zero leaves no legs, and `post` refuses an empty
        // movement. As the live callback does, the payment is recorded anyway.
        if (movement.legs.length > 0) {
          await this.ledger.post(tx, movement);
        } else {
          this.logger.error({
            msg: 'Replayed paid purchase credited nobody - every share came to zero',
            purchaseId: purchase.id,
          });
        }
      }

      await tx.transactionAudit.create({
        data: {
          transactionId: purchase.id,
          transactionType: TransactionTypeEnum.PURCHASE,
          oldStatus: TransactionStatusEnum.PENDING,
          newStatus: webhook.status,
          source: AUDIT_SOURCE_RESEND_CALLBACK,
        },
      });

      return tx.purchaseTransaction.findFirstOrThrow({
        where: { id: purchase.id },
        include: { feeDetails: { where: { deletedAt: null } } },
      });
    });

    return new ResendPurchaseCallbackResultDto({
      purchase: toDto(row),
      callback: new AppliedCallbackDto({
        webhookLogId: stored.id,
        receivedAt: stored.receivedAt as unknown as string,
        status: webhook.status,
      }),
      merchantNotification: isPaid ? await this.notifyReplayed(row) : null,
    });
  }

  /**
   * The purchase's fee split, from the rows `apps/config` reads for a live
   * callback, the same way: the provider's `PURCHASE` base fee on this method,
   * the merchant's fee on it, and its shareholders when there is an agent cut.
   * A 422 `FEE_NOT_CONFIGURED` naming what is missing.
   */
  private async purchaseFee(purchase: {
    id: number;
    merchantId: number;
    providerName: string;
    paymentMethodName: string;
    nominal: Prisma.Decimal;
  }): Promise<FeeCalculationResultDto> {
    const missing = (what: string): never => {
      throw ApiError.unprocessable(
        `Purchase ${purchase.id} can't be re-applied as paid: ${what}. Configure it, then try again.`,
        ApiErrorCode.FEE_NOT_CONFIGURED,
      );
    };

    const baseFee = await this.prismaMaster.baseFee.findFirst({
      where: {
        providerName: purchase.providerName,
        paymentMethodName: purchase.paymentMethodName,
        transactionType: TransactionTypeEnum.PURCHASE,
      },
      select: { id: true, feeProviderFixed: true, feeProviderPercentage: true },
    });
    if (!baseFee) {
      missing(
        `there is no PURCHASE base fee for ${purchase.providerName} on ${purchase.paymentMethodName}`,
      );
    }

    const merchantFee = await this.prismaMaster.merchantFee.findUnique({
      where: {
        merchantId_baseFeeId: {
          merchantId: purchase.merchantId,
          baseFeeId: baseFee!.id,
        },
      },
      select: {
        feeInternalFixed: true,
        feeInternalPercentage: true,
        feeAgentFixed: true,
        feeAgentPercentage: true,
      },
    });
    if (!merchantFee) {
      missing(
        `merchant ${purchase.merchantId} has no fee on ${purchase.providerName}'s ${purchase.paymentMethodName} purchase base fee`,
      );
    }

    const hasAgents =
      !new Decimal(merchantFee!.feeAgentFixed.toString()).isZero() ||
      !new Decimal(merchantFee!.feeAgentPercentage.toString()).isZero();
    const shareholders = hasAgents
      ? await this.prismaMaster.agentShareholder.findMany({
          where: { merchantId: purchase.merchantId },
          select: { agentId: true, percentagePerAgent: true },
        })
      : [];

    return calculatePurchaseFee({
      merchantId: purchase.merchantId,
      providerName: purchase.providerName,
      nominal: purchase.nominal,
      baseFee: baseFee!,
      merchantFee: merchantFee!,
      shareholders,
    });
  }

  /** The payin notification for a purchase just replayed as paid, never throwing. */
  private async notifyReplayed(row: {
    id: number;
    merchantId: number;
    systemReference: string;
    merchantReference: string;
    status: TransactionStatusEnum;
    nominal: Prisma.Decimal;
    netNominal: Prisma.Decimal;
    paidAt: Date | null;
  }): Promise<MerchantNotificationOutcomeDto> {
    try {
      await this.merchantNotification.send({
        kind: MerchantWebhookKind.PAYIN,
        transactionType: TransactionTypeEnum.PURCHASE,
        transactionId: row.id,
        merchantId: row.merchantId,
        status: row.status,
        body: buildPayinWebhookBody({
          systemReference: row.systemReference,
          merchantReference: row.merchantReference,
          nominal: row.nominal,
          netNominal: row.netNominal,
          status: row.status,
          paidAt: row.paidAt,
        }),
      });
      return new MerchantNotificationOutcomeDto({
        delivered: true,
        detail: null,
      });
    } catch (error) {
      const detail =
        error instanceof ResponseException
          ? error.getResponseDto().message
          : 'The notification could not be sent';
      this.logger.warn({
        msg: 'Replayed paid purchase; the merchant was not notified',
        purchaseId: row.id,
        merchantId: row.merchantId,
        detail,
        ...(error instanceof ResponseException ? {} : { error }),
      });
      return new MerchantNotificationOutcomeDto({ delivered: false, detail });
    }
  }
}

/** The statuses a purchase can never move out of, as the live callback has them. */
const TERMINAL_STATUSES: readonly string[] = [
  TransactionStatusEnum.SUCCESS,
  TransactionStatusEnum.FAILED,
  TransactionStatusEnum.EXPIRED,
  TransactionStatusEnum.CANCELLED,
];

/** Merge into `metadata` without discarding what the provider wrote there. */
function mergeMetadata(
  existing: Prisma.JsonValue,
  additions: Record<string, unknown>,
): Prisma.InputJsonValue {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};

  return { ...base, ...additions } as Prisma.InputJsonValue;
}

/**
 * The row holds Prisma Decimal and Date values where the DTO declares string;
 * the ToMoneyString / ToJakartaISO transforms convert them during
 * serialization, so the cast bridges the pre-serialization shape.
 */
function toDto(
  item: Prisma.PurchaseTransactionGetPayload<{ include: { feeDetails: true } }>,
): PurchaseTransactionDto {
  const { feeDetails, totalFeeCut } = mapFeeDetails(item.feeDetails);

  return new PurchaseTransactionDto({
    ...item,
    metadata: item.metadata as Record<string, unknown> | null,
    totalFeeCut,
    feeDetails,
  } as unknown as PurchaseTransactionDto);
}
