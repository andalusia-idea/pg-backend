import { TransactionTypeEnum } from '@app/microservice';
import { Prisma, PrismaClient } from '@dashboard/prisma';
import { ApiError, ApiErrorCode } from '../../shared/exception';

/** `TransactionAudit.source` for a callback an admin re-applied (B9). */
export const AUDIT_SOURCE_RESEND_CALLBACK = 'admin:resend-callback';

/** The `metadata` key a re-applied callback is recorded under, beside the callback's own. */
export const CALLBACK_REPLAY_METADATA_KEY = 'callbackReplay';

/** One logged provider callback, as resend-callback reads it. */
export type StoredCallback = {
  id: number;
  source: string;
  payload: Prisma.JsonValue;
  receivedAt: Date;
};

/**
 * The provider's last callback for a transaction: the newest `WebhookLog` row
 * `apps/transaction` matched to it.
 *
 * `apps/transaction` logs a callback before it processes it, and only once the
 * origin check and the schema have passed, so a row here is what the provider
 * really sent. A callback that never matched a transaction (`transactionId`
 * null) can't be found here, which is right: there is nothing to apply it to.
 *
 * A 422 `NO_STORED_CALLBACK` when there is none.
 */
export async function latestStoredCallback(
  prisma: Pick<PrismaClient, 'webhookLog'> | Prisma.TransactionClient,
  transactionType:
    | typeof TransactionTypeEnum.PURCHASE
    | typeof TransactionTypeEnum.DISBURSEMENT,
  transaction: { id: number; label: string },
): Promise<StoredCallback> {
  const stored = await prisma.webhookLog.findFirst({
    where: { transactionType, transactionId: transaction.id, deletedAt: null },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, source: true, payload: true, receivedAt: true },
  });

  if (!stored) {
    throw ApiError.unprocessable(
      `No provider callback has been received for ${transaction.label}, so there is nothing to re-apply. ` +
        'Ask the provider for its status; Refresh Status will do that once it is built.',
      ApiErrorCode.NO_STORED_CALLBACK,
    );
  }

  return stored;
}

/** A 422 `CALLBACK_NOT_REPLAYABLE`, with the reason the mapping gave. */
export function callbackNotReplayable(
  label: string,
  stored: StoredCallback,
  reason: string,
): never {
  throw ApiError.unprocessable(
    `The provider's last callback for ${label} (received ${stored.receivedAt.toISOString()}) can't be re-applied: ${reason}.`,
    ApiErrorCode.CALLBACK_NOT_REPLAYABLE,
  );
}

/** A 422 `CALLBACK_NOT_FINAL`: the provider's last word was still PENDING, or similar. */
export function callbackNotFinal(
  label: string,
  stored: StoredCallback,
  status: string,
): never {
  throw ApiError.unprocessable(
    `The provider's last callback for ${label} (received ${stored.receivedAt.toISOString()}) said ${status}, ` +
      'so there is no outcome to apply. Wait for its final callback, or resolve the payout by hand.',
    ApiErrorCode.CALLBACK_NOT_FINAL,
  );
}

/** What a re-applied callback records in the transaction's `metadata`. */
export function callbackReplayRecord(
  stored: StoredCallback,
  replayedBy: number,
  replayedAt: Date,
) {
  return {
    [CALLBACK_REPLAY_METADATA_KEY]: {
      webhookLogId: stored.id,
      receivedAt: stored.receivedAt.toISOString(),
      replayedBy,
      replayedAt: replayedAt.toISOString(),
    },
  };
}
