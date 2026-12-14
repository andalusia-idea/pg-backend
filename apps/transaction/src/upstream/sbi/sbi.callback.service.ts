import { SbiConfig } from '@app/configuration';
import { isIpAllowed } from '@app/microservice';
import { UpstreamWebhookTransferDto } from '@app/upstream';
import { Injectable, Logger } from '@nestjs/common';
import { mapSbiCallback } from './sbi.callback.mapper';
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

    const webhook = mapSbiCallback(payload);
    const { responseCode, integrationFault } = webhook.metadata as {
      responseCode: string | null;
      integrationFault: boolean;
    };

    this.logger.log({
      msg: 'SBI callback translated',
      systemReference,
      providerReference: webhook.providerReference,
      status: webhook.status,
      responseCode,
      integrationFault,
    });

    if (responseCode === null && webhook.message === null) {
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

    return { accepted: true, webhook };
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
