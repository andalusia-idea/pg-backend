import { ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookTransferDto } from '@app/upstream';
import { MotionPayTransferCallbackDto } from '../dto';
import { mapMotionPayTransferStatus } from '../helper';

export type MotionPayTransferMapping =
  | { accepted: false; reason: string }
  | { accepted: true; webhook: UpstreamWebhookTransferDto };

/**
 * MotionPay's Transfer callback, in the provider-neutral shape.
 *
 * Pure, and split out of `MotionPayTransferCallbackService.translate` so a
 * stored callback can be mapped again exactly as it was when it arrived (B9).
 * The origin check stays in the service.
 *
 * Refuses a callback missing either reference: our own is the lookup key, and
 * the provider's is what the row records.
 */
export function mapMotionPayTransferCallback(
  payload: MotionPayTransferCallbackDto,
): MotionPayTransferMapping {
  const providerReference = payload.data.transaction_id ?? '';
  const systemReference = payload.data.external_id ?? '';

  if (!providerReference)
    return { accepted: false, reason: 'no transaction_id' };
  if (!systemReference) return { accepted: false, reason: 'no external_id' };

  return {
    accepted: true,
    webhook: {
      systemReference,
      providerReference,
      providerName: ProviderNameEnum.MOTIONPAY,
      status: mapMotionPayTransferStatus(payload.status.code),
      message: payload.status.message ?? null,
      metadata: { [METADATA_KEY.TRANSFER_CALLBACK]: payload },
      rawPayload: payload as unknown as Record<string, unknown>,
    },
  };
}
