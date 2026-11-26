import { SbiConfig } from '@app/configuration';
import { isIpAllowed, ProviderNameEnum } from '@app/microservice';
import { METADATA_KEY, UpstreamWebhookTransferDto } from '@app/upstream';
import { Injectable, Logger } from '@nestjs/common';
import {
  parseSbiReplyFields,
  SBI_REPLY_FIELD,
  sbiMapperReply,
} from './sbi.constant';
import { SbiCallbackDto } from './sbi.dto';

export type SbiCallbackTranslation =
  | { accepted: false; reason: string }
  | { accepted: true; webhook: UpstreamWebhookTransferDto };

/**
 * Turn an SBI callback into the shape `DisbursementWebhookService` understands.
 *
 * The same job as `JatelindoTransferCallbackService`, against a much thinner
 * input. Jatelindo sends a JSON body with a `responseCode` field; SBI sends a
 * query string whose only statement of outcome is a sentence in `message`. So
 * this class is mostly `sbiMapperReply`, plus the origin check that is the only
 * authentication the callback has.
 */
@Injectable()
export class SbiCallbackService {
  private readonly logger = new Logger(SbiCallbackService.name);

  constructor(private readonly sbiConfig: SbiConfig) {}

  translate(
    payload: SbiCallbackDto,
    sourceIp: string | null,
  ): SbiCallbackTranslation {
    const systemReference = payload.clientId;

    if (!this.isAllowedOrigin(sourceIp)) {
      this.logger.warn({
        msg: 'SBI callback rejected: origin not in the allowlist',
        sourceIp,
        systemReference,
      });
      return { accepted: false, reason: 'origin not allowed' };
    }

    const raw = payload.message ?? '';
    const reply = sbiMapperReply(raw);
    const fields = parseSbiReplyFields(raw);

    // `serverId` is SBI's own id and the best reference available. Falling back
    // to our own reference rather than an empty string, for the same reason
    // `SbiService.createTransfer` does: `DisbursementTransaction
    // .providerReference` is `String? @unique`, so `''` would be taken by the
    // first payout and collide on every one after. Writing our own reference
    // back is also idempotent here - `createTransfer` already used it as its own
    // fallback, so the update is a no-op rather than a second distinct value.
    const providerReference =
      payload.serverId ?? fields[SBI_REPLY_FIELD.SERIAL] ?? systemReference;

    this.logger.log({
      msg: 'SBI callback translated',
      systemReference,
      providerReference,
      status: reply.status,
      responseCode: reply.responseCode,
      integrationFault: reply.integrationFault,
    });

    if (reply.responseCode === null && raw === '') {
      // Worth its own line. A callback with no message cannot say anything about
      // the outcome, so it resolves to PENDING and the reservation stays held -
      // correct, but it means the callback achieved nothing and somebody has to
      // run the status check.
      this.logger.warn({
        msg: 'SBI callback carried no message; outcome unresolved',
        systemReference,
        sourceIp,
      });
    }

    return {
      accepted: true,
      webhook: {
        systemReference,
        providerReference,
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
      },
    };
  }

  /**
   * SBI publishes one callback address - `103.177.144.188`, doc p. 4 - so unlike
   * the other two providers this allowlist can actually be filled in.
   *
   * Empty still means allow-any, to match `isIpAllowed` and the sibling
   * services. The warning fires on every callback while it stays empty, because
   * with no signature and no secret in the request there is otherwise nothing at
   * all standing between this endpoint and anyone who knows a `clientId`.
   */
  private isAllowedOrigin(sourceIp: string | null): boolean {
    const allowed = this.sbiConfig.CALLBACK_ALLOWED_IPS;

    if (allowed.length === 0) {
      this.logger.warn({
        msg: 'SBI_CALLBACK_ALLOWED_IPS is empty - the SBI callback is accepting any origin, and it has no signature to fall back on. Set it to 103.177.144.188 before production.',
        sourceIp,
      });
      return true;
    }

    return isIpAllowed(sourceIp, allowed);
  }
}
