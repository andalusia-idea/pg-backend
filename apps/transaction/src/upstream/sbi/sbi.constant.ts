import { EWalletEnum, TransactionStatusEnum } from '@app/microservice';

export const SBI_ENDPOINT = {
  /// Everything is this one path. Prepaid top-up, open-denom wallet top-up and
  /// the status check are the same endpoint with different query parameters -
  /// `jenis` absent for a top-up, 5 for inquiry, 6 for payment, and a status
  /// check is a top-up URL replayed with the original `refID`.
  TRANSACTION: '/http-get',
  BALANCE: '/http-get/balance',
};

/**
 * Our `bankCode` to SBI's `product` code.
 *
 * **GOPAY is deliberately absent, not empty.** SBI carries no GoPay product, and
 * an empty string would render as `product=` in the URL *and* be signed as an
 * empty field - so the request would go out, come back `RC:97`, and look like an
 * upstream fault rather than a routing mistake of ours. An absent key is
 * `undefined`, which can be refused before any money is reserved. Same reasoning
 * as the missing rows in `JATELINDO_CHANNEL`.
 *
 * A merchant needing GoPay must route to JATELINDO (channel 903) or MOTIONPAY.
 *
 * Confirm these three against this account's own price plan before going live:
 * product codes are per-member, not global.
 */
export const SBI_PRODUCT_CODE = {
  [EWalletEnum.DANA]: 'DANAD',
  [EWalletEnum.SHOPEEPAY]: 'SHOPEE',
  [EWalletEnum.OVO]: 'OVO',
} as const;

/**
 * Response codes, transcribed from DOKUMEN TEKNIS SMARTBILLER v2, pp. 8-9.
 *
 * Note `405`, `406` and `407` are SBI's own three-digit codes and have nothing
 * to do with HTTP status - the transport is always `200 text/plain`.
 */
export const SBI_RESPONSE_CODE = {
  SUCCESS: '00',
  PENDING: '02',

  CHECK_DESTINATION: '05',
  BILLER_TIMEOUT: '08',
  INVALID_DIGIT_COUNT: '12',
  WRONG_DESTINATION: '14',
  WRONG_METER_OR_IDPEL: '15',
  BLOCKED_METER_OR_IDPEL: '16',
  INVALID_AMOUNT: '17',
  INVALID_QTY: '21',
  NOT_AN_ORBIT_NUMBER: '22',
  PRODUCT_UNAVAILABLE_FOR_NUMBER: '23',
  NUMBER_NO_LONGER_ELIGIBLE: '24',
  DESTINATION_OUT_OF_ZONE: '25',
  DESTINATION_NOT_ON_BTS: '26',
  NUMBER_IN_GRACE_PERIOD: '27',
  BILLER_FAILED: '30',
  REFUNDED: '31',
  KWH_LIMIT_EXCEEDED: '47',
  TRANSACTION_OVER_LIMIT: '53',
  BILL_NOT_AVAILABLE: '81',
  DESTINATION_DIGIT_MISMATCH: '83',
  CUT_OFF_IN_PROGRESS: '84',
  PARTNER_INACTIVE: '85',
  INVALID_PARAMETER: '86',
  NO_ROUTE: '87',
  BILL_ALREADY_PAID: '88',
  PRODUCT_NOT_IN_PRICEPLAN: '89',
  NO_PRIOR_BILL_CHECK: '90',
  INVALID_PARTNER: '91',
  INVALID_IP: '92',
  INVALID_SIGNATURE: '93',
  DUPLICATE_REF_ID: '94',
  INVALID_ID: '95',
  INSUFFICIENT_BALANCE: '96',
  INVALID_PRODUCT_CODE: '97',
  OPERATOR_DISRUPTED: '98',
  CENTRAL_OPERATOR_FAILED: '99',
  NUMBER_NOT_TOPUPABLE: '405',
  DESTINATION_BLACKLISTED: '406',
  REJECTED_PENDING_EXISTS: '407',
} as const;
export type SBI_RESPONSE_CODE =
  (typeof SBI_RESPONSE_CODE)[keyof typeof SBI_RESPONSE_CODE];

/**
 * Response code to our transaction status.
 *
 * **SBI's document calls everything that is not `00` or `02` "TRANSAKSI GAGAL",
 * and three of those must not be believed.** That table is written for a prepaid
 * reseller topping up airtime, where a wrong answer costs a voucher. We are
 * reserving a merchant's money against an e-wallet credit, so the question
 * Jatelindo's spec answers with its "Need Check Status" column has to be asked
 * of this table by us - SBI has no such column.
 *
 * The three deviations, each one a case where SBI is reporting that *it does not
 * know* rather than that the transfer did not happen:
 *
 * - `08 Timeout dari biller` - the biller never answered SBI. SBI cannot know
 *   whether the wallet was credited, so neither can we. This is `E18` under a
 *   different name; `jatelindo.constant.ts` carries the argument in full.
 * - `94 Duplicate Reff ID` - **we already sent this one.** `refID` is our
 *   `systemReference`, globally unique per payout, so a duplicate means an
 *   earlier attempt at *this* transfer reached SBI and we never learned its
 *   outcome. Calling it FAILED releases the reservation on a transfer that may
 *   well have paid out; the only correct response is to go and check.
 * - `98 Sedang gangguan operator` - may be a refusal at the gate or a failure
 *   mid-flight, and the wording does not say which.
 *
 * Everything else is a verified FAILED: a validation refusal, a configuration
 * fault of ours, or an explicit statement of failure from the biller (`30`) or
 * the central operator (`99`).
 *
 * **This mapping presumes a status checker exists.** Every PENDING here is a
 * merchant's balance held in RESERVED until something resolves it, and SBI's
 * callback is not the thing to rely on for that - it carries no status field of
 * its own. Until the checker is built, prefer holding anyway: held money is
 * recoverable, released money is not.
 *
 * `31 Refund transaksi` is mapped FAILED, and that is right only while the row
 * is still PENDING - see `SBI_REVERSAL_CODES`.
 *
 * Typed as an exhaustive record so a new response code is a compile error here
 * rather than silently taking the default.
 */
const SBI_STATUS_BY_RESPONSE_CODE = {
  '00': TransactionStatusEnum.SUCCESS,

  // Outcome unknown. Hold the reservation and check the status.
  '02': TransactionStatusEnum.PENDING,
  '08': TransactionStatusEnum.PENDING,
  '94': TransactionStatusEnum.PENDING,
  '98': TransactionStatusEnum.PENDING,

  // Refused before anything moved: destination, amount or product validation.
  '05': TransactionStatusEnum.FAILED,
  '12': TransactionStatusEnum.FAILED,
  '14': TransactionStatusEnum.FAILED,
  '15': TransactionStatusEnum.FAILED,
  '16': TransactionStatusEnum.FAILED,
  '17': TransactionStatusEnum.FAILED,
  '21': TransactionStatusEnum.FAILED,
  '22': TransactionStatusEnum.FAILED,
  '23': TransactionStatusEnum.FAILED,
  '24': TransactionStatusEnum.FAILED,
  '25': TransactionStatusEnum.FAILED,
  '26': TransactionStatusEnum.FAILED,
  '27': TransactionStatusEnum.FAILED,
  '47': TransactionStatusEnum.FAILED,
  '53': TransactionStatusEnum.FAILED,
  '83': TransactionStatusEnum.FAILED,
  '405': TransactionStatusEnum.FAILED,
  '406': TransactionStatusEnum.FAILED,
  '407': TransactionStatusEnum.FAILED,

  // Refused at the gate, nothing attempted.
  '84': TransactionStatusEnum.FAILED,

  // Our own integration or float, not the merchant's payout. See
  // SBI_INTEGRATION_FAULT_CODES - these need an operator, not a retry.
  '85': TransactionStatusEnum.FAILED,
  '86': TransactionStatusEnum.FAILED,
  '87': TransactionStatusEnum.FAILED,
  '89': TransactionStatusEnum.FAILED,
  '91': TransactionStatusEnum.FAILED,
  '92': TransactionStatusEnum.FAILED,
  '93': TransactionStatusEnum.FAILED,
  '95': TransactionStatusEnum.FAILED,
  '96': TransactionStatusEnum.FAILED,
  '97': TransactionStatusEnum.FAILED,

  // The biller or the central operator answered, and the answer was no.
  '30': TransactionStatusEnum.FAILED,
  '99': TransactionStatusEnum.FAILED,

  // Reversal. Correct only while the row is still PENDING.
  '31': TransactionStatusEnum.FAILED,

  // Bill-payment codes. Unreachable on an e-wallet top-up, kept for
  // exhaustiveness so the PPOB rail cannot be added without revisiting them.
  '81': TransactionStatusEnum.FAILED,
  '88': TransactionStatusEnum.FAILED,
  '90': TransactionStatusEnum.FAILED,
} as const satisfies Record<SBI_RESPONSE_CODE, TransactionStatusEnum>;

/**
 * Codes that mean **stop sending and fetch a human** - the payout was never the
 * problem.
 *
 * All of them map to FAILED, because nothing moved and the reservation is safely
 * released. But a merchant told "your payout failed" when the real cause is our
 * signature, our IP or our empty float has been told something untrue, and a
 * cron that keeps feeding payouts into `93 Invalid signature` will fail every
 * one of them in turn. Worth a distinct alert from an ordinary rejection.
 *
 * `91 Invalid mitra` is the one this account returns today.
 */
export const SBI_INTEGRATION_FAULT_CODES: readonly SBI_RESPONSE_CODE[] = [
  SBI_RESPONSE_CODE.PARTNER_INACTIVE,
  SBI_RESPONSE_CODE.INVALID_PARAMETER,
  SBI_RESPONSE_CODE.NO_ROUTE,
  SBI_RESPONSE_CODE.PRODUCT_NOT_IN_PRICEPLAN,
  SBI_RESPONSE_CODE.INVALID_PARTNER,
  SBI_RESPONSE_CODE.INVALID_IP,
  SBI_RESPONSE_CODE.INVALID_SIGNATURE,
  SBI_RESPONSE_CODE.INVALID_ID,
  SBI_RESPONSE_CODE.INSUFFICIENT_BALANCE,
  SBI_RESPONSE_CODE.INVALID_PRODUCT_CODE,
];

/**
 * Codes that describe money moving **back**, not a transfer that never happened.
 *
 * `31` arriving while the row is PENDING is a plain failure, and the status map
 * handles it. Arriving after the row settled SUCCESS it is a reversal - and the
 * terminal-status guard in `DisbursementWebhookService.handle` discards it
 * silently, because a settled row ignores further callbacks by design.
 *
 * There is no reversal path for a payout today: `BalanceReasonEnum` has
 * `PAYIN_REVERSED` but no payout equivalent, so an SBI refund cannot be posted
 * at all. Until that exists, a `31` on a settled payout has to be reconciled by
 * hand through `BalanceAdjustment`.
 */
export const SBI_REVERSAL_CODES: readonly SBI_RESPONSE_CODE[] = [
  SBI_RESPONSE_CODE.REFUNDED,
];

/**
 * An unrecognised code is treated as unresolved, not as failed.
 *
 * Same default as Jatelindo and for the same reason, with one addition: SBI's
 * codes are not a closed set the way a bank's are. `405`-`407` were plainly
 * appended to a two-digit scheme after the fact, so the next addition will be
 * whatever they choose. Leaving it PENDING costs a status call; getting it wrong
 * costs a double payment.
 */
export const sbiMapperResponseCode = (
  responseCode: string,
): TransactionStatusEnum =>
  SBI_STATUS_BY_RESPONSE_CODE[responseCode as SBI_RESPONSE_CODE] ??
  TransactionStatusEnum.PENDING;

/**
 * The reply is a **sentence**, not a document.
 *
 * `content-type: text/plain`, one line, and the shape differs by outcome:
 *
 *     TRX T25.0895352090205 SUKSES, HRG:24493 SN:R240814.1900.210036. SALDO:...
 *     GAGAL, RC:14. TRX TP15.082236929165 KET:Nomor tujuan salah. SALDO:...
 *
 * **A success carries no RC at all** - it is identified by the word `SUKSES`. So
 * this cannot be driven off the code alone the way Jatelindo's can: the code is
 * the authority when it is there, and the keyword is all there is when it is not.
 *
 * The separator is not stable. Three spellings are already on record, all from
 * SBI's own material:
 *
 *     RC : 96          Postman collection, spaces either side
 *     RC:14.           technical document p. 10
 *     RC:91 .TRX       live reply to this account, space before the period
 *
 * Hence `\s*` on both sides of the colon. One to three digits, so `405` is read
 * whole rather than as `40`.
 */
export const SBI_RESPONSE_CODE_PATTERN = /RC\s*:\s*(\d{1,3})/i;

/** The words SBI puts at the front of a reply. `GAGAL` wins if both appear. */
export const SBI_REPLY_KEYWORD = {
  SUCCESS: 'SUKSES',
  FAILED: 'GAGAL',
} as const;

export interface SbiReply {
  readonly status: TransactionStatusEnum;
  /** Null when the reply carried no `RC:` at all, which is the success case. */
  readonly responseCode: string | null;
  /** True when the code says the fault is ours, not the payout's. */
  readonly integrationFault: boolean;
}

/**
 * Classify a reply.
 *
 * Order matters, and it is deliberately code-first:
 *
 * 1. A recognised `RC:` is the authority. It is the only part of the reply SBI
 *    documents as having a fixed meaning.
 * 2. An unrecognised `RC:` is PENDING, per `sbiMapperResponseCode`.
 * 3. No code and the reply says `SUKSES` - SUCCESS. The normal successful
 *    top-up.
 * 4. Anything else - `GAGAL` with no readable code, an empty body, an HTML error
 *    page from a proxy, a line truncated mid-sentence - is **PENDING**.
 *
 * Step 4 is the one worth defending. A bare `GAGAL` with no code does not say
 * whether the wallet was credited, and neither does a connection that died
 * halfway through the sentence. Reading either as FAILED releases the merchant's
 * reservation on a transfer whose outcome we never learned. A payout we cannot
 * parse is a payout we have to go and ask about.
 */
export const sbiMapperReply = (reply: string): SbiReply => {
  const text = reply ?? '';
  const code = SBI_RESPONSE_CODE_PATTERN.exec(text)?.[1] ?? null;

  if (code !== null) {
    return {
      status: sbiMapperResponseCode(code),
      responseCode: code,
      integrationFault: SBI_INTEGRATION_FAULT_CODES.includes(
        code as SBI_RESPONSE_CODE,
      ),
    };
  }

  const upper = text.toUpperCase();
  const status =
    !upper.includes(SBI_REPLY_KEYWORD.FAILED) &&
    upper.includes(SBI_REPLY_KEYWORD.SUCCESS)
      ? TransactionStatusEnum.SUCCESS
      : TransactionStatusEnum.PENDING;

  return { status, responseCode: null, integrationFault: false };
};

/**
 * The labels SBI puts in a reply, in the spelling it uses.
 *
 * `Serverid` really is spelled that way in the PPOB replies while the callback
 * query string calls the same thing `serverId`, so every lookup here is done
 * upper-cased - see `parseSbiReplyFields`.
 */
export const SBI_REPLY_FIELD = {
  /** What we were charged, in whole rupiah. Not the amount sent to the wallet. */
  PRICE: 'HRG',
  /** The operator's serial. For a wallet top-up this is the closest thing to a provider reference. */
  SERIAL: 'SN',
  /** Our float with SBI after the transaction. Can be negative - they allow it. */
  BALANCE: 'SALDO',
  /** Our own `refID`, echoed back. Not a provider reference. */
  REF_ID: 'REFID',
  /** Free-text reason on a failure. */
  DESCRIPTION: 'KET',
  /** Free-text reason on a failure, in the other dialect. */
  MESSAGE: 'MSG',
  /** SBI's own transaction id. Present on PPOB replies and on the callback. */
  SERVER_ID: 'SERVERID',
  /** The destination, as SBI read it. */
  CUSTOMER_ID: 'IDPEL',
} as const;

/**
 * Split a reply into its labelled fields.
 *
 * **A value cannot be read as "up to the next period".** Look at the two
 * success replies SBI documents:
 *
 *     ... HRG:2000 SN:2406070152923229 REFID:id-plangg1.
 *     ... HRG:24493 SN: R240814.1900.210036. SALDO:640555995 REFID:703674299.
 *
 * The second serial contains two periods of its own and a space after the
 * colon. So a value runs until the **next known label**, which is the only
 * boundary the format actually has - and that is why the label list above has to
 * be complete rather than merely sufficient for today's fields.
 *
 * Keys come back upper-cased, so `Serverid` and `serverId` land in one place.
 * Trailing periods and whitespace are trimmed; everything else is left exactly
 * as SBI sent it, because this is evidence that gets persisted.
 */
export const parseSbiReplyFields = (
  reply: string,
): Readonly<Record<string, string>> => {
  const text = reply ?? '';
  const labels = [
    ...Object.values(SBI_REPLY_FIELD),
    // Not fields we read, but boundaries we must stop at.
    'RC',
    'TIME',
    // `DATA`, not `@DATA`: the PPOB replies write `@DATA:` but `` cannot sit
    // between a space and an `@`, so the label never matched and `IDPEL` ran on
    // into the next section. The stray `@` is trimmed off the preceding value
    // below. The Postman status reply writes it bare as `DATA:` anyway.
    'DATA',
    'TAGIHAN',
    'ADMIN',
    'TOTAL',
  ];

  const boundary = new RegExp(`\\b(${labels.join('|')})\\s*:`, 'gi');
  const fields: Record<string, string> = {};

  const marks: { label: string; from: number; to: number }[] = [];
  for (let m = boundary.exec(text); m !== null; m = boundary.exec(text)) {
    marks.push({
      label: m[1].toUpperCase(),
      from: m.index,
      to: m.index + m[0].length,
    });
  }

  marks.forEach((mark, index) => {
    const end = marks[index + 1]?.from ?? text.length;
    // Trailing `.` ends a sentence and trailing `@` is the orphan from `@DATA:`.
    // Neither is part of the value; periods *inside* it are - see `SN:`.
    const value = text
      .slice(mark.to, end)
      .trim()
      .replace(/[.@]+$/, '')
      .trim();

    // First occurrence wins. A reply that repeats a label is malformed, and the
    // earlier value is the one the sentence is actually about.
    if (!(mark.label in fields) && value !== '') fields[mark.label] = value;
  });

  return fields;
};

/**
 * Read a whole-rupiah integer out of a reply field.
 *
 * Returns null rather than NaN or 0: a balance we could not read is not a
 * balance of zero, and `RC:96 Saldo tidak cukup` is the failure that follows
 * from believing it was.
 */
export const parseSbiInteger = (value: string | undefined): number | null => {
  if (value === undefined) return null;

  // SBI writes plain digits with an optional sign - no separators, no decimals.
  // Anything else is a format change we want to see as null, not coerce.
  const match = /^-?\d+$/.exec(value.trim());
  if (!match) return null;

  const parsed = Number(match[0]);
  return Number.isSafeInteger(parsed) ? parsed : null;
};
