import { ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookQrisDto } from '@app/upstream';
import { MotionPayQrisCallbackDto } from '../dto';
import { mapMotionPayStatus, parseMotionPayTimestamp } from '../helper';

/**
 * MotionPay's QRIS payment notification, in the provider-neutral shape.
 *
 * Pure, and split out of `MotionPayQrisCallbackService.translate` so a stored
 * callback can be mapped again exactly as it was when it arrived: the dashboard
 * re-applies one this way (B9). The origin check stays in the service, because
 * a stored callback already passed it.
 */
export function mapMotionPayQrisCallback(
  payload: MotionPayQrisCallbackDto,
): UpstreamWebhookQrisDto {
  return {
    systemReference: payload.external_id,
    providerReference: payload.transaction_id,
    merchantReference: payload.external_id ?? null,
    providerName: ProviderNameEnum.MOTIONPAY,
    status: mapMotionPayStatus({
      status: payload.status,
      description: payload.description,
      expiredDate: payload.expired_date,
      paidDate: payload.paid_date,
    }),
    // Null when nothing was paid, which is the normal case for an expiry.
    // Defaulting to "now" would stamp a payment time onto a transaction that
    // was never paid, and `paidAt` is what settlement treats as the moment
    // money arrived.
    paidAt: parseMotionPayTimestamp(payload.paid_date),
    metadata: { [METADATA_KEY.QRIS_CALLBACK]: payload },
    // Kept separately and unaltered: the webhook log exists to hold what
    // actually arrived, and a normalised copy is not evidence.
    rawPayload: payload as unknown as Record<string, unknown>,
  };
}
