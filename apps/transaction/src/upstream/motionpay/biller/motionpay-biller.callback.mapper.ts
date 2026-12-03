import { ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookTransferDto } from '@app/upstream';
import { MotionPayBillerCallbackDto } from '../dto';
import {
  mapMotionPayBillerStatus,
  motionPayBillerSystemReference,
} from '../helper';

export type MotionPayBillerMapping =
  | { accepted: false; reason: string }
  | { accepted: true; webhook: UpstreamWebhookTransferDto };

/**
 * MotionPay's Biller (e-wallet top-up) callback, in the provider-neutral shape.
 *
 * Pure, and split out of `MotionPayBillerCallbackService.translate` so a stored
 * callback can be mapped again exactly as it was when it arrived (B9). The
 * origin check stays in the service.
 */
export function mapMotionPayBillerCallback(
  payload: MotionPayBillerCallbackDto,
): MotionPayBillerMapping {
  const data = payload.data as Record<string, string> | null;
  const paymentReference = data?.external_id ?? '';
  const providerReference = data?.transaction_id ?? '';

  if (!providerReference)
    return { accepted: false, reason: 'no transaction_id' };
  if (!paymentReference) return { accepted: false, reason: 'no external_id' };

  return {
    accepted: true,
    webhook: {
      // The callback echoes the *payment* leg's external_id, which is our
      // systemReference plus a suffix. Stripping it is what lets the business
      // layer look the row up by the reference it actually stores.
      systemReference: motionPayBillerSystemReference(paymentReference),
      providerReference,
      providerName: ProviderNameEnum.MOTIONPAY,
      status: mapMotionPayBillerStatus(payload.status),
      message: payload.description || payload.message || null,
      metadata: { [METADATA_KEY.TRANSFER_CALLBACK]: payload },
      rawPayload: payload as unknown as Record<string, unknown>,
    },
  };
}
