import {
  MERCHANT_WEBHOOK_TIMEOUT_MS,
  type MerchantPayinWebhookBody,
  type MerchantPayoutWebhookBody,
  type TransactionStatusEnum,
  type TransactionTypeEnum,
} from '@app/microservice';
import { PRISMA_MASTER_PROVIDER_KEY } from '@app/prisma';
import { PrismaClient } from '@dashboard/prisma';
import { HttpService } from '@nestjs/axios';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isAxiosError } from 'axios';
import { firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { ApiError, ApiErrorCode } from '../../shared/exception';

/** Which of the merchant's two webhook URLs a notification goes to. */
export const MerchantWebhookKind = {
  PAYIN: 'payin',
  PAYOUT: 'payout',
} as const;
export type MerchantWebhookKind =
  (typeof MerchantWebhookKind)[keyof typeof MerchantWebhookKind];

/**
 * `TransactionAudit.source` for a re-sent notification. The table records
 * status changes; these rows carry the same status in both columns, so the
 * source is what says an admin re-sent a notification, and how it went.
 */
export const NOTIFY_MERCHANT_AUDIT_SOURCE = {
  DELIVERED: 'admin:notify-merchant',
  FAILED: 'admin:notify-merchant:failed',
} as const;

/** One notification to re-send, already built by the shared builder. */
export type MerchantNotification = {
  kind: MerchantWebhookKind;
  transactionType: TransactionTypeEnum;
  transactionId: number;
  merchantId: number;
  status: TransactionStatusEnum;
  body: MerchantPayinWebhookBody | MerchantPayoutWebhookBody;
};

/**
 * Re-sends a payin or payout notification to the merchant, for an admin (B9).
 *
 * `apps/transaction` sends each notification once, when a provider callback
 * settles the transaction, and never retries: a merchant whose endpoint was
 * down at that moment is simply never told. This is the manual replay that
 * gap calls for.
 *
 * The callers build the body with `@app/microservice`'s shared builder, the
 * one `apps/transaction` uses, so a re-sent notification is the same body. It
 * goes out the same way too: plain JSON, no signature header, the same 10
 * second timeout.
 *
 * Unlike the original send, this one reports how it went. The admin is
 * waiting for the answer, so a refusal or a timeout is a 502 naming what
 * happened, not a log line.
 */
@Injectable()
export class MerchantNotificationService {
  private readonly logger = new Logger(MerchantNotificationService.name);

  constructor(
    @Inject(PRISMA_MASTER_PROVIDER_KEY)
    private readonly prismaMaster: PrismaClient,
    private readonly httpService: HttpService,
  ) {}

  /**
   * POSTs the notification, records the attempt, and answers how it went.
   *
   * - No URL registered for this kind: 422 `WEBHOOK_URL_NOT_SET`. Nothing is
   *   sent, so nothing is recorded.
   * - Any 2xx: delivered, and recorded as such.
   * - Anything else, including a timeout or a refused connection: recorded as
   *   failed, then a 502 `MERCHANT_WEBHOOK_FAILED`.
   *
   * The audit row's `createdBy` is the admin, stamped from CLS by the audit
   * extension.
   */
  async send(notification: MerchantNotification): Promise<void> {
    const { kind, merchantId } = notification;
    const url = await this.webhookUrl(merchantId, kind);

    if (!url) {
      throw ApiError.unprocessable(
        `Merchant ${merchantId} has no ${kind} webhook URL registered`,
        ApiErrorCode.WEBHOOK_URL_NOT_SET,
      );
    }

    let failure: string | null = null;
    try {
      await firstValueFrom(
        this.httpService
          .post<unknown>(url, notification.body)
          .pipe(timeout(MERCHANT_WEBHOOK_TIMEOUT_MS)),
      );
    } catch (error) {
      failure = describeFailure(error);
    }

    await this.prismaMaster.transactionAudit.create({
      data: {
        transactionId: notification.transactionId,
        transactionType: notification.transactionType,
        oldStatus: notification.status,
        newStatus: notification.status,
        source: failure
          ? NOTIFY_MERCHANT_AUDIT_SOURCE.FAILED
          : NOTIFY_MERCHANT_AUDIT_SOURCE.DELIVERED,
      },
    });

    if (failure) {
      this.logger.warn({
        msg: `Merchant ${kind} webhook re-send failed`,
        transactionType: notification.transactionType,
        transactionId: notification.transactionId,
        merchantId,
        failure,
      });

      throw ApiError.badGateway(
        `The merchant's ${kind} webhook did not accept the notification: ${failure}`,
        ApiErrorCode.MERCHANT_WEBHOOK_FAILED,
      );
    }

    this.logger.log({
      msg: `Merchant ${kind} webhook re-sent`,
      transactionType: notification.transactionType,
      transactionId: notification.transactionId,
      merchantId,
    });
  }

  /**
   * The merchant's URL for this kind, or null. Read as `apps/auth` reads it
   * for `apps/transaction`: by the merchant's user id, from the primary.
   */
  private async webhookUrl(
    merchantId: number,
    kind: MerchantWebhookKind,
  ): Promise<string | null> {
    const signature = await this.prismaMaster.merchantSignature.findUnique({
      where: { userId: merchantId },
      select: { payinUrl: true, payoutUrl: true },
    });

    const url =
      kind === MerchantWebhookKind.PAYIN
        ? signature?.payinUrl
        : signature?.payoutUrl;

    return url ? url : null;
  }
}

/** What went wrong, in words an admin can act on. Never the URL itself. */
function describeFailure(error: unknown): string {
  if (error instanceof TimeoutError) {
    return `no answer within ${MERCHANT_WEBHOOK_TIMEOUT_MS / 1000} seconds`;
  }

  if (isAxiosError(error)) {
    if (error.response) return `it answered HTTP ${error.response.status}`;
    if (error.code) return `it could not be reached (${error.code})`;
  }

  return 'it could not be reached';
}
