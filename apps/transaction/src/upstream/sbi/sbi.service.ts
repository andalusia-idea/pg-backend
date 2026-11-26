import {
  isUpstreamTransportFailure,
  METADATA_KEY,
  UpstreamTransferException,
  UpstreamTransferRequestDto,
  UpstreamTransferResponseDto,
  UpstreamTransferStep,
} from '@app/upstream';
import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import {
  parseSbiReplyFields,
  SBI_ENDPOINT,
  SBI_PRODUCT_CODE,
  SBI_REPLY_FIELD,
  sbiMapperReply,
} from './sbi.constant';
import { SbiDenomBebasRequestDto } from './sbi.dto';
import { SbiAuthService } from './sbi.auth.service';
import {
  HttpMethodEnum,
  ProviderNameEnum,
  TransactionStatusEnum,
} from '@app/microservice';
import Decimal from 'decimal.js';

// Without a decorator TypeScript emits no `design:paramtypes`, so Nest cannot
// see the two constructor dependencies and resolution fails at boot. It has not
// bitten yet only because nothing imports SbiModule.
@Injectable()
export class SbiService {
  private readonly logger = new Logger(SbiService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly authService: SbiAuthService,
  ) {}

  static readonly systemReferenceMaxLength = 32;

  async createTransfer(
    params: UpstreamTransferRequestDto,
  ): Promise<UpstreamTransferResponseDto> {
    const product = this.requireProduct(params);
    const qty = this.toWholeRupiah(params);
    const sign = this.authService.buildSignature({
      product: product,
      dest: params.accountNumber,
      refID: params.systemReference,
    });
    const queryParams: SbiDenomBebasRequestDto = {
      product: product,
      dest: params.accountNumber,
      refID: params.systemReference,
      memberID: this.authService.getMemberID(),
      qty,
      sign: sign,
    };
    let raw: string;
    try {
      raw = await this.authService.request(this.createTransfer.name, {
        // GET. Every SBI endpoint is one - the live capture in the comment at
        // the foot of this file is `GET /V1/http-get?...` - and a POST carrying
        // the same values as query parameters is at the mercy of whatever proxy
        // sits in front of them.
        method: HttpMethodEnum.GET,
        url: SBI_ENDPOINT.TRANSACTION,
        params: queryParams,
      });
    } catch (error) {
      // Wrapped, and not allowed to escape as a bare `UpstreamException`.
      // `DisbursementService.recordFailure` reads `outcomeUnknown` off an
      // `UpstreamTransferException` and defaults it to **false** when the error
      // is any other kind - which would mark a timed-out payout FAILED and hand
      // the reservation back while the money may already have reached the
      // wallet. SBI answers refusals with `200 RC:nn`, so an exception out of
      // the transport is nearly always the unknown case.
      throw new UpstreamTransferException({
        provider: ProviderNameEnum.SBI,
        message: 'open-denom transfer failed',
        // PAYMENT, not INQUIRY: a single call, with no inquiry leg to fail.
        step: UpstreamTransferStep.PAYMENT,
        outcomeUnknown: isUpstreamTransportFailure(error),
        cause: error,
        context: error instanceof Error ? { cause: error.message } : {},
      });
    }

    const reply = sbiMapperReply(raw);
    const fields = parseSbiReplyFields(raw);

    // `Serverid` is SBI's own id and appears on PPOB replies; a wallet top-up
    // gives only the operator's serial. Null when the reply carried neither,
    // which every failure reply does.
    const providerReference =
      fields[SBI_REPLY_FIELD.SERVER_ID] ??
      fields[SBI_REPLY_FIELD.SERIAL] ??
      null;

    this.logger.log({
      msg: 'Sbi open-denom transfer',
      systemReference: params.systemReference,
      product,
      qty,
      status: reply.status,
      responseCode: reply.responseCode,
      integrationFault: reply.integrationFault,
      providerReference,
    });

    // Only an outright rejection is a failure, and it has to **throw** rather
    // than be returned as `status: FAILED`. The caller releases the reservation
    // in `recordFailure`, on the catch path only; a returned FAILED goes through
    // `recordUpstreamResult`, which writes the status and leaves the money in
    // RESERVED with nothing left to release it.
    //
    // `outcomeUnknown` is false here on purpose: SBI answered, and the answer
    // was no. `sbiMapperReply` has already held back the three codes where it
    // was really saying it does not know - those arrive here as PENDING.
    //
    // No `beneficiary`: SBI has no inquiry leg, so nothing about the destination
    // has been confirmed by anyone and claiming otherwise would put an
    // unverified wallet number on the row as a verified one.
    if (reply.status === TransactionStatusEnum.FAILED) {
      throw new UpstreamTransferException({
        provider: ProviderNameEnum.SBI,
        message:
          fields[SBI_REPLY_FIELD.DESCRIPTION] ??
          fields[SBI_REPLY_FIELD.MESSAGE] ??
          'open-denom transfer rejected',
        step: UpstreamTransferStep.PAYMENT,
        outcomeUnknown: false,
        context: {
          responseCode: reply.responseCode,
          integrationFault: reply.integrationFault,
          [METADATA_KEY.TRANSFER_PAYMENT]: raw,
        },
      });
    }

    if (providerReference === null) {
      this.logger.warn({
        msg: 'Sbi accepted the transfer without a reference; falling back to our own',
        systemReference: params.systemReference,
        status: reply.status,
      });
    }

    const res: UpstreamTransferResponseDto = {
      systemReference: params.systemReference,
      // **Never `''`.** `DisbursementTransaction.providerReference` is
      // `String? @unique`, and Postgres treats the empty string as a value - so
      // the first SBI payout would take it and every one after would fail the
      // unique index inside `recordUpstreamResult`, which swallows the error and
      // leaves the row unmatched.
      //
      // Our own reference is the defensible fallback rather than a fabrication:
      // SBI's status check is keyed by *our* refID, so it genuinely is the
      // handle their record is addressed by.
      providerReference: providerReference ?? params.systemReference,
      bankReference: null,
      accountNumber: params.accountNumber,
      // Echoed, not blanked. `recordUpstreamResult` writes this straight onto
      // the row, so `''` would erase the name the merchant supplied on every
      // payout. SBI never returns one - there is no inquiry - so the merchant's
      // own unverified value is the most that is true.
      accountHolderName: params.accountHolderName ?? '',
      bankCode: params.bankCode,
      status: reply.status,
      nominal: params.amount,
      message: raw === '' ? null : raw,
      metadata: {
        [METADATA_KEY.TRANSFER_PAYMENT]: raw,
        responseCode: reply.responseCode,
        integrationFault: reply.integrationFault,
        fields,
      },
    };
    return res;
  }

  /**
   * The SBI product code for this wallet, or a refusal.
   *
   * **SBI covers three of the four wallets** - DANA, OVO and ShopeePay - while
   * `bankCode` is a bare `Type.String()`. So a GOPAY payout, or anything on the
   * `TRANSFERBANK` rail, arrives here with nothing to map to. Routing is data,
   * not code: one dashboard row pairing `TRANSFEREWALLET_GOPAY` with SBI is all
   * it takes, and now that `DisbursementService.route` has an SBI branch,
   * nothing between that row and this line checks the pairing.
   *
   * **Refused here rather than left to SBI to refuse.** `noImplicitAny` is off,
   * so an unmapped code used to sail straight through as `undefined`: the
   * signature would be built over the literal string `"undefined"`, axios would
   * drop the empty `product` parameter, and SBI would answer `RC:93 Invalid
   * signature` - blaming our signing for what is really a routing row. The
   * reservation comes back either way, so this is not a money bug; what it costs
   * is the operator reading that row being able to tell what to fix.
   */
  private requireProduct(params: UpstreamTransferRequestDto): string {
    const product = (SBI_PRODUCT_CODE as Record<string, string | undefined>)[
      params.bankCode
    ];

    if (product === undefined) {
      throw new UpstreamTransferException({
        provider: ProviderNameEnum.SBI,
        message: `SBI has no open-denom product for ${params.bankCode}`,
        // PAYMENT, not INQUIRY: SBI has no inquiry leg to attribute this to.
        step: UpstreamTransferStep.PAYMENT,
        // Nothing was sent, so the money verifiably did not move and
        // `recordFailure` is right to give the reservation back.
        outcomeUnknown: false,
        context: {
          systemReference: params.systemReference,
          bankCode: params.bankCode,
          supported: Object.keys(SBI_PRODUCT_CODE),
        },
      });
    }

    return product;
  }

  /**
   * The open-denom amount, as SBI wants it.
   *
   * **`qty` carries rupiah, not a quantity.** Open denom overloads the
   * parameter - `qty=50000` means fifty thousand rupiah, not fifty thousand
   * top-ups (doc p. 6). `amount.value` is a `MoneyType`, which the disbursement
   * layer builds with `toFixed(2)`, so passing it through unconverted sends
   * `qty=10000.00` and SBI answers `RC:17 INVALID AMOUNT` or `RC:21 QTY tidak
   * sesuai ketentuan`.
   *
   * **Rejected rather than rounded**, deliberately. The reservation was taken
   * for `netNominal`; sending a rounded figure would move a different amount
   * from the one held, and the gap would be invisible afterwards - the row would
   * record what we meant to send, SBI would record what we sent, and nothing
   * would reconcile them. A fraction of a rupiah cannot reach an e-wallet
   * anyway, so there is nothing to round *to*: the request is wrong, and saying
   * so is the only honest answer.
   */
  private toWholeRupiah(params: UpstreamTransferRequestDto): string {
    const amount = new Decimal(params.amount.value);

    if (!amount.isInteger() || amount.lessThanOrEqualTo(0)) {
      throw new UpstreamTransferException({
        provider: ProviderNameEnum.SBI,
        message: `open-denom qty must be a positive whole rupiah amount, got ${params.amount.value}`,
        // PAYMENT, not INQUIRY: SBI is a single call with no inquiry leg, so
        // filing this under TRANSFER_ACCOUNT_INQUIRY_ERROR would name a leg that
        // does not exist on this rail.
        step: UpstreamTransferStep.PAYMENT,
        // Nothing was sent, so the money verifiably did not move and
        // `recordFailure` is right to give the reservation back.
        outcomeUnknown: false,
        context: {
          systemReference: params.systemReference,
          amount: params.amount.value,
        },
      });
    }

    return amount.toFixed(0);
  }
}

// @SMART BILLER INDONESIA ， Got Invalid mitra error. Please kindly help check:

// GET /V1/http-get?product=DANAD&dest=0895393712855&refID=220a8aeb-143a-47f8-879e-4360a05f680d&memberID=C49153&qty=10000&sign=aahZOQ0XNN9RNsZk-ggJEDsDsQU HTTP/1.1
// Postman-Token: a980fd0d-64b7-404c-b6ce-ab5918ca749f
// Host: ws.smartbiller.co.id
// User-Agent: PostmanRuntime/2.12.0
// Accept: */*
// Accept-Encoding: gzip, deflate, br
// Connection: keep-alive

// HTTP/1.1 200 OK
// server: nginx/1.24.0 (Ubuntu)
// date: Mon, 26 Oct 2026 08:32:51 GMT
// content-type: text/plain; charset=utf-8
// content-length: 59
// connection: keep-alive

// GAGAL, RC:91 .TRX DANAD.0895393712855 KET:Invalid mitra. #4
