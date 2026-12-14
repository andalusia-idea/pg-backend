import { randomBytes } from 'crypto';

/**
 * How long a reference the dashboard writes. The same target
 * `apps/transaction` uses (`DEFAULT_SYSTEM_REFERENCE_LENGTH`).
 */
export const SYSTEM_REFERENCE_LENGTH = 32;

const TRANSACTION_TYPE_CODE: Record<string, string> = {
  PURCHASE: 'P',
  TOPUP: 'T',
  WITHDRAW: 'W',
  DISBURSEMENT: 'D',
};

/**
 * Two characters per payment method. `apps/transaction`'s codes, plus `US`
 * for USDT, which only withdrawals use.
 */
const PAYMENT_METHOD_CODE: Record<string, string> = {
  QRIS: 'QR',
  VIRTUALACCOUNT: 'VA',
  DIRECTEWALLET: 'DE',
  TRANSFERBANK: 'TB',
  TRANSFEREWALLET_DANA: 'TD',
  TRANSFEREWALLET_GOPAY: 'TG',
  TRANSFEREWALLET_OVO: 'TO',
  TRANSFEREWALLET_SHOPEEPAY: 'TS',
  USDT: 'US',
};

const PROVIDER_CODE: Record<string, string> = {
  INTERNAL: 'INTER',
  MOTIONPAY: 'MTNPY',
  TELEANJAR: 'TLNJR',
  JATELINDO: 'JATEL',
  SBI: 'SBI00',
  NOBU: 'NOBU0',
};

/** Random hex of exactly `length` characters. */
const randomHex = (length: number): string =>
  randomBytes(Math.ceil(length / 2))
    .toString('hex')
    .slice(0, length);

/**
 * Our reference for a transaction the dashboard creates: a top-up or a
 * withdrawal.
 *
 * The same structured format `apps/transaction` writes
 * (`{13 ms}{1 type}{2 method}{5 provider}-{userId}-{random hex}`), so its
 * `extractSystemReference` reads ours too and a log line names its owner.
 * Copied rather than shared, per the dashboard's ground rule that app code
 * stays app-local (`docs/engine/dashboard-migration.md` §1).
 *
 * No provider length budget is needed. These references are not sent to a
 * provider today: top-ups and withdrawals are both approved by hand. 32
 * characters fits every provider's limit if API approval is added.
 *
 * Uniqueness rests on the column's `@unique` and on the random tail: 8 hex
 * characters for a 2-digit user id, on top of a millisecond timestamp.
 */
export function generateSystemReference(params: {
  userId: number;
  transactionType: string;
  paymentMethodName: string;
  providerName: string;
}): string {
  const type = TRANSACTION_TYPE_CODE[params.transactionType] ?? '0';
  const method = PAYMENT_METHOD_CODE[params.paymentMethodName] ?? '00';
  const provider = PROVIDER_CODE[params.providerName] ?? '00000';

  const structured = `${Date.now()}${type}${method}${provider}-${params.userId}`;
  const suffixLength = SYSTEM_REFERENCE_LENGTH - structured.length - 1;
  if (suffixLength < 1) return structured;

  return `${structured}-${randomHex(suffixLength)}`;
}
