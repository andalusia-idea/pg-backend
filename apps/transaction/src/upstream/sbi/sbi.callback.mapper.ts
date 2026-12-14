import { ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookTransferDto } from '@app/upstream';
import {
  parseSbiReplyFields,
  SBI_REPLY_FIELD,
  sbiMapperReply,
} from './sbi.constant';
import { SbiCallbackDto } from './sbi.dto';

/**
 * SBI's callback, in the provider-neutral shape.
 *
 * Pure, and split out of `SbiCallbackService.translate` so a stored callback
 * can be mapped again exactly as it was when it arrived (B9). The origin check
 * and the logging stay in the service.
 *
 * SBI's only statement of outcome is a sentence in `message`, which
 * `sbiMapperReply` reads. `serverId` is SBI's own id and the best reference
 * available; failing that the reply's serial, and failing that our own
 * reference, because `providerReference` is unique and `''` would collide on
 * every payout after the first.
 */
export function mapSbiCallback(
  payload: SbiCallbackDto,
): UpstreamWebhookTransferDto {
  const systemReference = payload.clientId;
  const raw = payload.message ?? '';
  const reply = sbiMapperReply(raw);
  const fields = parseSbiReplyFields(raw);

  return {
    systemReference,
    providerReference:
      payload.serverId ?? fields[SBI_REPLY_FIELD.SERIAL] ?? systemReference,
    providerName: ProviderNameEnum.SBI,
    status: reply.status,
    message: raw === '' ? null : raw,
    metadata: {
      [METADATA_KEY.TRANSFER_CALLBACK]: payload,
      responseCode: reply.responseCode,
      integrationFault: reply.integrationFault,
      fields,
    },
    rawPayload: payload,
  };
}
