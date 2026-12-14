import { HttpMethodEnum, ProviderNameEnum } from '@app/microservice';
import {
  METADATA_KEY,
  UpstreamException,
  UpstreamTransferStatusRequestDto,
  UpstreamTransferStatusResponseDto,
} from '@app/upstream';
import { Injectable, Logger } from '@nestjs/common';
import { SbiAuthService } from './sbi.auth.service';
import {
  parseSbiInteger,
  parseSbiReplyFields,
  SBI_ENDPOINT,
  SBI_REPLY_FIELD,
  sbiMapperReply,
} from './sbi.constant';
import { SbiCheckStatusRequestDto } from './sbi.dto';

/**
 * What `transactionStatus` needs in `metadata`, beyond the reference.
 *
 * SBI's status check is keyed by `product` + `dest` + `refID`, not by `refID`
 * alone - so unlike every other provider's status call, our own reference is not
 * enough to ask the question. That is what the optional `metadata` on
 * `UpstreamTransferStatusRequestSchema` is for, and these are the two keys it
 * has to carry. Both come straight off the `DisbursementTransaction` row:
 * `product` from `SBI_PRODUCT_CODE[bankCode]`, `dest` from `accountNumber`.
 */
export const SBI_STATUS_METADATA_KEY = {
  PRODUCT: 'product',
  DEST: 'dest',
} as const;

@Injectable()
export class SbiOtherService {
  private readonly logger = new Logger(SbiOtherService.name);

  constructor(private readonly authService: SbiAuthService) {}

  /**
   * Ask SBI what became of a payout.
   *
   * **This is built to the Postman collection, not to the document, and it is
   * the riskiest call in the integration.** The technical document gives a
   * status format for Jabber only (`CST.TUJUAN.PIN`, p. 3) and none at all for
   * HTTP-GET. The collection's CHECK STATUS entry is the same `/http-get` path
   * as a top-up with the same `product`, `dest` and `refID` - the only
   * difference being that `qty` is absent.
   *
   * So the thing that distinguishes "tell me about this payout" from "send this
   * payout" is a missing parameter. If SBI defaults a missing `qty` to 1 rather
   * than treating the call as an enquiry, a status check sends a transaction.
   * What stands between that and a double payment is `RC:94 Duplicate Reff ID`,
   * because `refID` is our `systemReference` and SBI has already seen it - which
   * is the second reason `94` maps to PENDING instead of FAILED.
   *
   * That is a guard, not a design. **Confirm the HTTP-GET status format with SBI
   * before anything calls this on a schedule.** Until then it is safe to call by
   * hand on a payout already known to be in flight, and not safe to put behind a
   * poller.
   *
   * The collection's sample also uses `product=PLN` - a bill, not a wallet - so
   * the open-denom case is doubly unverified.
   */
  async transactionStatus(
    dto: UpstreamTransferStatusRequestDto,
  ): Promise<UpstreamTransferStatusResponseDto> {
    const product = dto.metadata?.[SBI_STATUS_METADATA_KEY.PRODUCT];
    const dest = dto.metadata?.[SBI_STATUS_METADATA_KEY.DEST];

    // Checked before the signature, because the failure is silent otherwise: a
    // missing value stringifies into the canonical form as "undefined", SBI
    // answers RC:93, and the log shows a signature problem rather than a
    // caller that forgot to pass the product.
    if (typeof product !== 'string' || product === '') {
      throw this.missingMetadata(SBI_STATUS_METADATA_KEY.PRODUCT, dto);
    }
    if (typeof dest !== 'string' || dest === '') {
      throw this.missingMetadata(SBI_STATUS_METADATA_KEY.DEST, dto);
    }

    const queryParams: SbiCheckStatusRequestDto = {
      product,
      dest,
      refID: dto.systemReference,
      memberID: this.authService.getMemberID(),
      sign: this.authService.buildSignature({
        product,
        dest,
        refID: dto.systemReference,
      }),
    };

    const raw = await this.authService.request(this.transactionStatus.name, {
      method: HttpMethodEnum.GET,
      url: SBI_ENDPOINT.TRANSACTION,
      params: queryParams,
    });

    const reply = sbiMapperReply(raw);
    const fields = parseSbiReplyFields(raw);

    this.logger.log({
      msg: 'Sbi transaction status',
      systemReference: dto.systemReference,
      status: reply.status,
      responseCode: reply.responseCode,
      integrationFault: reply.integrationFault,
    });

    return {
      systemReference: dto.systemReference,
      // `Serverid` first, `SN` second. On a PPOB reply SBI gives its own
      // transaction id; on a wallet top-up it gives only the operator's serial,
      // which is the closest thing to a provider reference that exists. The
      // caller's existing value is preferred over neither - an empty string
      // beats overwriting a reference we already had with nothing.
      providerReference:
        fields[SBI_REPLY_FIELD.SERVER_ID] ??
        fields[SBI_REPLY_FIELD.SERIAL] ??
        dto.providerReference ??
        '',
      status: reply.status,
      message: raw === '' ? null : raw,
      metadata: {
        [METADATA_KEY.TRANSFER_STATUS]: raw,
        responseCode: reply.responseCode,
        integrationFault: reply.integrationFault,
        fields,
      },
    };
  }

  /**
   * Our own float with SBI.
   *
   * Worth having because `RC:96 Saldo tidak cukup` is a predictable failure
   * rather than an exceptional one - it is our balance, not the merchant's, and
   * nothing in the payout path currently looks at it. A payout refused for our
   * empty float is in `SBI_INTEGRATION_FAULT_CODES` for exactly that reason.
   *
   * The reply is a bare number and **may be negative** - SBI's own sample is
   * `-283695`, so they run a credit line rather than a prepaid float. Do not
   * treat a negative balance as a parse failure.
   *
   * `balance` is null when the reply could not be read as an integer, which
   * includes the case where it is an `RC:` line instead of a number. Null is not
   * zero: see `parseSbiInteger`.
   */
  async balanceInquiry(): Promise<{
    balance: number | null;
    raw: string;
  }> {
    const raw = await this.authService.request(this.balanceInquiry.name, {
      method: HttpMethodEnum.GET,
      url: SBI_ENDPOINT.BALANCE,
      params: {
        memberID: this.authService.getMemberID(),
        sign: this.authService.buildBalanceSignature(),
      },
    });

    const balance = parseSbiInteger(raw);

    if (balance === null) {
      // Not thrown. A balance check is diagnostic, and the caller deciding what
      // to do about an unreadable one is better placed than a throw that takes
      // down whatever asked.
      this.logger.warn({
        msg: 'Sbi balance could not be read as a number',
        reply: raw,
      });
    }

    return { balance, raw };
  }

  private missingMetadata(
    key: string,
    dto: UpstreamTransferStatusRequestDto,
  ): UpstreamException {
    return new UpstreamException(
      ProviderNameEnum.SBI,
      `transactionStatus needs metadata.${key}; SBI keys its status check by product + dest + refID, not by refID alone`,
      {
        systemReference: dto.systemReference,
        // `status` is deliberately absent: this never reached SBI, so the
        // outcome of the payout is genuinely unknown and must stay PENDING.
        metadata: dto.metadata,
      },
    );
  }
}
