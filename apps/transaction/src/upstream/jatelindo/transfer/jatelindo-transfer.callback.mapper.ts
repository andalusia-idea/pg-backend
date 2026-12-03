import { ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookTransferDto } from '@app/upstream';
import { JatelindoTransferCallbackDto } from '../dto';
import {
  JATELINDO_RESPONSE_CODE,
  jatelindoMapperResponseCode,
} from '../helper';

/**
 * Jatelindo's transfer callback, in the provider-neutral shape.
 *
 * Pure, and split out of `JatelindoTransferCallbackService.translate` so a
 * stored callback can be mapped again exactly as it was when it arrived (B9).
 * The origin check stays in the service.
 */
export function mapJatelindoTransferCallback(
  payload: JatelindoTransferCallbackDto,
): UpstreamWebhookTransferDto {
  return {
    systemReference: payload.traceNumber,
    providerReference: payload.jpaReferenceNo,
    providerName: ProviderNameEnum.JATELINDO,
    status: jatelindoMapperResponseCode(
      payload.status.responseCode as JATELINDO_RESPONSE_CODE,
    ),
    message: payload.status.message,
    metadata: { [METADATA_KEY.TRANSFER_CALLBACK]: payload },
    rawPayload: payload,
  };
}
