import Decimal from 'decimal.js';
import { TransactionStatusEnum } from './microservice.enum';

/**
 * The payin and payout notifications we POST to a merchant's registered
 * webhook URLs, built in one place.
 *
 * Two senders use these: `apps/transaction`, when a provider callback settles
 * a transaction, and `apps/dashboard`, when an admin re-sends a notification
 * the merchant missed (B9's notify-merchant). The merchant must not be able to
 * tell the two apart, so neither builds the body itself.
 *
 * Plain functions over plain values, with no validation stack attached: the
 * dashboard (class-validator) and the transactional apps (TypeBox) both call
 * them. `WebhookPayinSchema` and `WebhookPayoutSchema` in `apps/transaction`
 * document the same shapes for the merchant-facing API.
 *
 * There is no signature header. The body goes out as plain JSON, exactly as
 * it always has.
 */

/** How long a merchant's endpoint gets before an attempt is given up. */
export const MERCHANT_WEBHOOK_TIMEOUT_MS = 10_000;

/** Anything `decimal.js` can read: a Decimal, Prisma's Decimal, a string. */
export type MerchantWebhookMoney = Decimal.Value | { toString(): string };

export type MerchantWebhookAmount = { value: string; currency: 'IDR' };

/** What a merchant's payin URL receives. */
export type MerchantPayinWebhookBody = {
  /** Our `systemReference`. */
  transactionId: string;
  merchantReference: string;
  amount: MerchantWebhookAmount;
  netAmount: MerchantWebhookAmount;
  fee: MerchantWebhookAmount;
  status: TransactionStatusEnum;
  /** ISO 8601 UTC. Null when the transaction was not paid. */
  paidAt: string | null;
};

/** What a merchant's payout URL receives. */
export type MerchantPayoutWebhookBody = MerchantPayinWebhookBody & {
  beneficiary: {
    bankCode: string;
    accountNumber: string;
    accountHolderName: string;
  };
};

const toDecimal = (value: MerchantWebhookMoney): Decimal =>
  new Decimal(value.toString());

const idr = (value: Decimal): MerchantWebhookAmount => ({
  value: value.toFixed(2),
  currency: 'IDR',
});

/**
 * ISO 8601 UTC. `toLocaleString()` would emit the server's locale, such as
 * "9/2/2026, 4:15:53 PM", which no merchant can parse reliably and which
 * changes with the host's configuration.
 */
const isoOrNull = (date: Date | null): string | null =>
  date ? date.toISOString() : null;

/**
 * The payin notification.
 *
 * `netNominal` is what the merchant was credited. When a payment settled with
 * no fee breakdown, that is the gross, and the caller passes `nominal` here.
 * The fee is `nominal - netNominal`, as it always has been.
 */
export function buildPayinWebhookBody(input: {
  systemReference: string;
  merchantReference: string;
  nominal: MerchantWebhookMoney;
  netNominal: MerchantWebhookMoney;
  status: TransactionStatusEnum;
  paidAt: Date | null;
}): MerchantPayinWebhookBody {
  const nominal = toDecimal(input.nominal);
  const netNominal = toDecimal(input.netNominal);

  return {
    transactionId: input.systemReference,
    merchantReference: input.merchantReference,
    amount: idr(nominal),
    netAmount: idr(netNominal),
    fee: idr(nominal.minus(netNominal)),
    status: input.status,
    paidAt: isoOrNull(input.paidAt),
  };
}

/**
 * The payout notification.
 *
 * `netNominal` is the amount reserved when the payout was created, the
 * nominal plus fees, so the fee is the absolute difference.
 */
export function buildPayoutWebhookBody(input: {
  systemReference: string;
  merchantReference: string;
  nominal: MerchantWebhookMoney;
  netNominal: MerchantWebhookMoney;
  status: TransactionStatusEnum;
  bankCode: string;
  accountNumber: string;
  accountHolderName: string;
  paidAt: Date | null;
}): MerchantPayoutWebhookBody {
  const nominal = toDecimal(input.nominal);
  const netNominal = toDecimal(input.netNominal);

  return {
    transactionId: input.systemReference,
    merchantReference: input.merchantReference,
    amount: idr(nominal),
    netAmount: idr(netNominal),
    fee: idr(nominal.minus(netNominal).abs()),
    status: input.status,
    beneficiary: {
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      accountHolderName: input.accountHolderName,
    },
    paidAt: isoOrNull(input.paidAt),
  };
}
