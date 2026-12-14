import { MotionPayConfig } from '@app/configuration';
import { isIpAllowed } from '@app/microservice';
import { UpstreamWebhookTransferDto } from '@app/upstream';
import { Injectable, Logger } from '@nestjs/common';
import { MotionPayTransferCallbackDto } from '../dto';
import { mapMotionPayTransferCallback } from './motionpay-transfer.callback.mapper';

/**
 * Either a normalised notification the business layer can act on, or a reason
 * we are not going to act at all.
 */
export type MotionPayTransferTranslation =
  | { accepted: false; reason: string }
  | { accepted: true; webhook: UpstreamWebhookTransferDto };

/**
 * Translates MotionPay's Transfer callback into the provider-neutral shape.
 *
 * The sibling of `MotionPayQrisCallbackService`, and deliberately the same
 * shape: translation only, no knowledge of disbursements, fees or balances.
 * That is what keeps `upstream/` a leaf.
 *
 * **This callback is even weaker than the QRIS one.** It carries no signature,
 * no secret, and — unlike QRIS — no amount, so there is nothing in the body to
 * corroborate against at all. It is a bare "transaction X is now Y" from an
 * unauthenticated source, for a flow that moves money *out*. Since `503a602`
 * the settlement path writes that status without re-reading it from the
 * provider, so the origin allowlist below is the only check it gets
 * (`docs/batch/settlement-explained.md`, §10).
 */
@Injectable()
export class MotionPayTransferCallbackService {
  private readonly logger = new Logger(MotionPayTransferCallbackService.name);

  constructor(private readonly motionPayConfig: MotionPayConfig) {}

  translate(
    payload: MotionPayTransferCallbackDto,
    sourceIp: string | null,
  ): MotionPayTransferTranslation {
    const providerReference = payload.data.transaction_id ?? '';
    const systemReference = payload.data.external_id ?? '';

    if (!this.isAllowedOrigin(sourceIp)) {
      this.logger.warn({
        msg: 'Transfer callback rejected: origin not in the MotionPay allowlist',
        sourceIp,
        systemReference,
      });
      return { accepted: false, reason: 'origin not allowed' };
    }

    // Without our own reference there is nothing to look up, and without the
    // provider's there is nothing to record: the mapper refuses either.
    const mapped = mapMotionPayTransferCallback(payload);
    if (!mapped.accepted) {
      this.logger.warn({
        msg: `Transfer callback refused: ${mapped.reason}`,
        sourceIp,
        providerReference,
        systemReference,
      });
    }
    return mapped;
  }

  /**
   * Empty allowlist means unrestricted, which is the current state until Flash
   * give us their egress ranges. Warned about loudly rather than passed over,
   * because an unset allowlist on an unsigned callback is a live risk, not a
   * configuration detail.
   */
  private isAllowedOrigin(sourceIp: string | null): boolean {
    const allowed = this.motionPayConfig.CALLBACK_ALLOWED_IPS;
    if (allowed.length === 0) {
      this.logger.warn({
        msg: 'MOTIONPAY_CALLBACK_ALLOWED_IPS is empty - the Transfer callback is accepting any origin. Set it before production.',
        sourceIp,
      });
      return true;
    }
    return isIpAllowed(sourceIp, allowed);
  }
}
