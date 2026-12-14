import {
  buildPayinWebhookBody,
  FeeCalculateConfigClient,
  FeeCalculationResultDto,
  MERCHANT_WEBHOOK_TIMEOUT_MS,
  MerchantSignatureAuthClient,
  PaymentMethodNameEnum,
  ProviderNameEnum,
  getAuditUserId,
  purchaseFeeDetailRows,
  SYSTEM_USER_ID,
  TransactionStatusEnum,
  TransactionTypeEnum,
} from '@app/microservice';
import { PRISMA_MASTER_PROVIDER_KEY } from '@app/prisma';
import { UpstreamWebhookQrisDto } from '@app/upstream';
import { HttpService } from '@nestjs/axios';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@transaction/prisma';
import Decimal from 'decimal.js';
import { firstValueFrom, timeout } from 'rxjs';
import { WebhookPayinDto } from './purchase.dto';
import { BalanceService, buildPayinCaptured } from '@app/balance';

/**
 * What the caller should answer the provider with.
 *
 * MotionPay retries a non-200 three times at five-minute intervals, then drops
 * the notification permanently. So `retry` is only ever true for a failure that
 * a later attempt could plausibly get past - never for something that will
 * still be true in five minutes.
 *
 * Nothing here answers `retry: true` since `503a602` removed the provider
 * re-read, the one step whose failure asked for a retry. A failure now throws,
 * and the controller answers 500 for it all the same.
 */
export type WebhookOutcome = { retry: boolean; reason: string };

const done = (reason: string): WebhookOutcome => ({ retry: false, reason });

/** Statuses a transaction can never move out of. */
const TERMINAL_STATUSES: readonly TransactionStatusEnum[] = [
  TransactionStatusEnum.SUCCESS,
  TransactionStatusEnum.FAILED,
  TransactionStatusEnum.EXPIRED,
  TransactionStatusEnum.CANCELLED,
];

@Injectable()
export class PurchaseWebhookService {
  private readonly logger = new Logger(PurchaseWebhookService.name);

  constructor(
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly balanceService: BalanceService,

    private readonly httpService: HttpService,
    private readonly feeCalculateClient: FeeCalculateConfigClient,
    private readonly merchantSignatureClient: MerchantSignatureAuthClient,
  ) {}

  private readonly transactionType = TransactionTypeEnum.PURCHASE;
  private readonly paymentMethodName = PaymentMethodNameEnum.QRIS;

  /**
   * Settle a purchase from a provider payment notification.
   *
   * **The status and `paidAt` in the notification are written as they are.**
   * Until `503a602` this re-read the status from the provider over an
   * authenticated call first; nothing does now. MotionPay publishes no callback
   * signature, so the only thing between a forged `SUCCESS` and a credited
   * merchant is the origin allowlist in the provider's callback translator.
   * `docs/batch/settlement-explained.md` (§10) records what that means for
   * settlement.
   *
   * The flow, and every step's failure is deliberate:
   *
   * 1. log the raw payload - evidence first, matched or not;
   * 2. find our transaction; unknown means stop, no retry will help;
   * 3. terminal already means stop, which is what makes retries idempotent;
   * 4. write the outcome the notification carries - fees only on SUCCESS;
   * 5. notify the merchant, separately and non-fatally.
   */
  async handle(payload: UpstreamWebhookQrisDto): Promise<WebhookOutcome> {
    const purchase = await this.findPurchase(payload.providerReference);

    await this.recordWebhook(purchase?.id ?? null, payload);

    if (!purchase) {
      this.logger.warn({
        msg: 'QRIS callback for an unknown transaction',
        providerReference: payload.providerReference,
      });
      return done('unknown transaction');
    }

    if (TERMINAL_STATUSES.includes(purchase.status as TransactionStatusEnum)) {
      // The idempotency guard. MotionPay retries, and a duplicate must not
      // re-run the fee calculation, re-notify the merchant, or later move a
      // balance twice. The payload is still logged above, so a duplicate is
      // recorded even though it changes nothing.
      this.logger.debug({
        msg: 'QRIS callback for an already-settled transaction, ignoring',
        purchaseId: purchase.id,
        status: purchase.status,
      });
      return done('already terminal');
    }

    await this.settle(purchase, payload);

    return done(`settled as ${payload.status}`);
  }

  /**
   * Write the notification's outcome, then notify the merchant.
   *
   * **Every terminal status is written, not just SUCCESS.** An expired QR that
   * only ever updated on payment would sit PENDING forever, and the whole point
   * of deriving EXPIRED from the provider's `FAILED` is to be able to close
   * those out.
   */
  private async settle(
    purchase: PurchaseRow,
    payload: UpstreamWebhookQrisDto,
  ): Promise<void> {
    const status = payload.status;
    const isPaid = status === TransactionStatusEnum.SUCCESS;

    // Fees only for money that actually arrived. A QR that expired earns
    // nothing, so writing a breakdown for it would be noise settlement has to
    // filter back out.
    const fee = isPaid
      ? await this.calculateFee({
          merchantId: purchase.merchantId,
          providerName: purchase.providerName as ProviderNameEnum,
          nominal: purchase.nominal.toFixed(2),
        })
      : null;

    const netNominal = fee
      ? new Decimal(fee.merchantFee.netNominal)
      : purchase.nominal;

    await this.prismaMaster.$transaction(async (tx) => {
      await tx.purchaseTransaction.update({
        where: { id: purchase.id },
        data: {
          status: payload.status,
          // Null unless the provider says money arrived. Defaulting to "now"
          // would stamp a payment time on a transaction nobody ever paid.
          paidAt: payload.paidAt,
          ...(fee
            ? {
                netNominal,
                // The rows the dashboard writes when it re-applies a stored
                // callback (B9): one shared builder, so both read alike.
                feeDetails: {
                  create: purchaseFeeDetailRows(
                    fee,
                    getAuditUserId() ?? SYSTEM_USER_ID,
                  ),
                },
              }
            : {}),
          metadata: this.mergeMetadata(purchase.metadata, {
            ...payload.metadata,
          }),
        },
      });

      if (isPaid) {
        // The provider's callback triggered this, not a person and not a
        // cron, so the audit identity is the SYSTEM principal.
        const movement = buildPayinCaptured({
          purchaseId: purchase.id,
          merchantId: purchase.merchantId,
          grossNominal: purchase.nominal,
          fee,
          createdBy: SYSTEM_USER_ID,
        });

        // Every share being zero leaves no legs at all, and `post` rejects an
        // empty movement - which would roll back the update above, the very
        // failure dropping the zero legs is meant to prevent. Reachable when a
        // fixed provider fee swallows the whole amount: the merchant nets
        // nothing and there is nothing left for anyone else. The payment is
        // recorded anyway, loudly, because money arrived and nobody was
        // credited for it.
        if (movement.legs.length === 0) {
          this.logger.error({
            msg: 'Paid QRIS credited nobody - every share came to zero',
            purchaseId: purchase.id,
            nominal: purchase.nominal.toFixed(2),
          });
        } else {
          await this.balanceService.post(tx, movement);
        }
      }
    });

    this.logger.log({
      msg: 'QRIS transaction settled from callback',
      purchaseId: purchase.id,
      status: payload.status,
      feesWritten: fee !== null,
    });

    if (!isPaid) return;

    if (!fee) {
      // The payment is recorded either way - refusing to record money that
      // moved because a fee service was down would be strictly worse. The
      // settlement sweep re-derives the breakdown for any SUCCESS without one.
      this.logger.error({
        msg: 'Paid QRIS settled with no fee detail - needs the settlement sweep',
        purchaseId: purchase.id,
      });
    }

    await this.notifyMerchant(purchase, netNominal, payload.paidAt, status);
  }

  /**
   * Tell the merchant their payment landed.
   *
   * **Never fatal.** The transaction is already settled at this point, so
   * throwing would make the provider retry a notification we have fully
   * processed - and the retry would exit at the terminal-status guard, so the
   * merchant would never be told at all. A failure here is logged and left for
   * the webhook retry job.
   */
  private async notifyMerchant(
    purchase: PurchaseRow,
    netNominal: Decimal,
    paidAt: Date | null,
    status: TransactionStatusEnum,
  ): Promise<void> {
    try {
      const { payinUrl } =
        await this.merchantSignatureClient.findMerchantWebhookUrl({
          userId: purchase.merchantId,
        });
      if (!payinUrl) return;

      // Built by the shared builder, which the dashboard's notify-merchant
      // also uses, so a re-sent notification is the same body as this one.
      const body: WebhookPayinDto = buildPayinWebhookBody({
        systemReference: purchase.systemReference,
        merchantReference: purchase.merchantReference,
        nominal: purchase.nominal,
        netNominal,
        status,
        paidAt,
      });

      await firstValueFrom(
        this.httpService
          .post<unknown>(payinUrl, body)
          .pipe(timeout(MERCHANT_WEBHOOK_TIMEOUT_MS)),
      );

      this.logger.log({
        msg: 'Merchant payin webhook delivered',
        purchaseId: purchase.id,
        merchantId: purchase.merchantId,
      });
    } catch (error) {
      // TODO(webhook-retry): queue for redelivery with backoff, and expose a
      // manual replay endpoint. Until then a merchant whose endpoint was down
      // has to reconcile from the status query.
      this.logger.error({
        msg: 'Merchant payin webhook failed - transaction IS settled, merchant was not notified',
        purchaseId: purchase.id,
        merchantId: purchase.merchantId,
        error,
      });
    }
  }

  private async findPurchase(providerReference: string) {
    try {
      return await this.prismaMaster.purchaseTransaction.findUnique({
        where: { providerReference },
        select: {
          id: true,
          systemReference: true,
          merchantReference: true,
          merchantId: true,
          providerName: true,
          status: true,
          nominal: true,
          metadata: true,
        },
      });
    } catch (error) {
      this.logger.error({
        msg: 'Lookup failed while handling a QRIS callback',
        providerReference,
        error,
      });
      return null;
    }
  }

  /**
   * Evidence first, and the **raw** payload - not our normalised copy.
   *
   * The log exists to answer "what did they actually send us" during a dispute,
   * and a shape we rewrote cannot answer that. A failure to record is logged
   * but does not stop settlement: losing the audit copy is bad, failing to
   * record a payment is worse.
   */
  private async recordWebhook(
    purchaseId: number | null,
    payload: UpstreamWebhookQrisDto,
  ): Promise<void> {
    try {
      await this.prismaMaster.webhookLog.create({
        data: {
          transactionId: purchaseId,
          providerReference: payload.providerReference,
          transactionType: this.transactionType,
          source: payload.providerName,
          payload: payload.rawPayload as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      this.logger.error({
        msg: 'Could not persist the QRIS callback payload',
        providerReference: payload.providerReference,
        error,
      });
    }
  }

  private async calculateFee({
    merchantId,
    providerName,
    nominal,
  }: {
    merchantId: number;
    providerName: ProviderNameEnum;
    nominal: string;
  }): Promise<FeeCalculationResultDto | null> {
    try {
      return await this.feeCalculateClient.purchase({
        merchantId,
        providerName,
        paymentMethodName: this.paymentMethodName,
        nominal,
      });
    } catch (error) {
      this.logger.error({
        msg: 'Fee calculation failed while settling a paid QRIS',
        merchantId,
        error,
      });
      return null;
    }
  }

  /**
   * Merge new evidence into `metadata` without discarding what is there.
   *
   * The column holds one object keyed by event - `{ QRIS_CREATE, QRIS_CALLBACK,
   * QRIS_STATUS }`, from `METADATA_KEY` - so each stage keeps its own payload. A
   * plain assignment would let the callback erase the create response, which is
   * half of what a disputed payment is argued from.
   *
   * Rows written before those keys were renamed carry the old spellings
   * (`CREATE_QRIS`, …). Nothing reads `metadata` by key, so the mix is
   * cosmetic - but it is worth knowing before grepping production evidence.
   */
  private mergeMetadata(
    existing: Prisma.JsonValue,
    additions: Record<string, unknown>,
  ): Prisma.InputJsonValue {
    const base =
      existing && typeof existing === 'object' && !Array.isArray(existing)
        ? (existing as Record<string, unknown>)
        : {};

    return { ...base, ...additions } as Prisma.InputJsonValue;
  }
}

type PurchaseRow = {
  id: number;
  systemReference: string;
  merchantReference: string;
  merchantId: number;
  providerName: string;
  status: string;
  nominal: Decimal;
  metadata: Prisma.JsonValue;
};
