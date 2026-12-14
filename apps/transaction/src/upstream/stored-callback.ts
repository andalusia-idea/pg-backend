import { PaymentMethodNameEnum, ProviderNameEnum } from '@app/microservice';
import {
  UpstreamWebhookQrisDto,
  UpstreamWebhookTransferDto,
} from '@app/upstream';
import { TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { mapMotionPayBillerCallback } from './motionpay/biller/motionpay-biller.callback.mapper';
import { JatelindoTransferCallbackSchema } from './jatelindo/dto';
import { mapJatelindoTransferCallback } from './jatelindo/transfer/jatelindo-transfer.callback.mapper';
import {
  MotionPayBillerCallbackSchema,
  MotionPayQrisCallbackSchema,
  MotionPayTransferCallbackSchema,
} from './motionpay/dto';
import { mapMotionPayQrisCallback } from './motionpay/qris/motionpay-qris.callback.mapper';
import { mapMotionPayTransferCallback } from './motionpay/transfer/motionpay-transfer.callback.mapper';
import { mapSbiCallback } from './sbi/sbi.callback.mapper';
import { SbiCallbackSchema } from './sbi/sbi.dto';

/**
 * A stored callback, mapped again, or why it can't be.
 *
 * `reason` is written to be shown to an admin as it is.
 */
export type StoredCallbackMapping<T> =
  { accepted: true; webhook: T } | { accepted: false; reason: string };

/**
 * Map a provider's stored payin callback (`WebhookLog.payload`) into the
 * provider-neutral shape, exactly as it was mapped when it arrived.
 *
 * For the dashboard's resend-callback (B9), which re-applies a callback that
 * was logged but never settled the purchase. The stored payload passed the
 * provider's origin check and schema on arrival (it is logged only after
 * both), and is checked against the schema again here, since a row is only as
 * trustworthy as whatever last wrote it.
 *
 * MotionPay is the only provider with a payin callback today: NOBU has no
 * payin route (B16).
 */
export function mapStoredPurchaseCallback(
  providerName: string,
  payload: unknown,
): StoredCallbackMapping<UpstreamWebhookQrisDto> {
  if (providerName !== ProviderNameEnum.MOTIONPAY) {
    return {
      accepted: false,
      reason: `${providerName} has no payin callback this system reads`,
    };
  }

  if (!fits(MotionPayQrisCallbackSchema, payload)) {
    return {
      accepted: false,
      reason:
        'the stored callback is not in the shape of a MotionPay QRIS callback',
    };
  }

  return { accepted: true, webhook: mapMotionPayQrisCallback(payload) };
}

/**
 * Map a provider's stored payout callback into the provider-neutral shape,
 * exactly as it was mapped when it arrived. For the dashboard's
 * resend-callback (B9); see `mapStoredPurchaseCallback`.
 *
 * MotionPay pays a bank account over its Transfer rail and an e-wallet over its
 * Biller rail, each with its own callback. Which one a payout used follows its
 * payment method, the same rule `DisbursementService.route()` sends it by.
 */
export function mapStoredPayoutCallback(
  providerName: string,
  paymentMethodName: string,
  payload: unknown,
): StoredCallbackMapping<UpstreamWebhookTransferDto> {
  const notShaped = (what: string) => ({
    accepted: false as const,
    reason: `the stored callback is not in the shape of ${what}`,
  });

  switch (providerName) {
    case ProviderNameEnum.MOTIONPAY:
      if (paymentMethodName === PaymentMethodNameEnum.TRANSFERBANK) {
        return fits(MotionPayTransferCallbackSchema, payload)
          ? mapMotionPayTransferCallback(payload)
          : notShaped('a MotionPay Transfer callback');
      }
      return fits(MotionPayBillerCallbackSchema, payload)
        ? mapMotionPayBillerCallback(payload)
        : notShaped('a MotionPay Biller callback');

    case ProviderNameEnum.JATELINDO:
      return fits(JatelindoTransferCallbackSchema, payload)
        ? { accepted: true, webhook: mapJatelindoTransferCallback(payload) }
        : notShaped('a Jatelindo transfer callback');

    case ProviderNameEnum.SBI:
      return fits(SbiCallbackSchema, payload)
        ? { accepted: true, webhook: mapSbiCallback(payload) }
        : notShaped('an SBI callback');

    default:
      return {
        accepted: false,
        reason: `${providerName} has no payout callback this system reads`,
      };
  }
}

const fits = <T extends TSchema>(
  schema: T,
  payload: unknown,
): payload is import('@sinclair/typebox').Static<T> =>
  Value.Check(schema, payload);
