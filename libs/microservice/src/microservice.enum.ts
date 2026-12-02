import { Type } from '@sinclair/typebox';

export const MoneyType = Type.String({
  pattern: '^\\d+(\\.\\d{1,2})?$',
  minLength: 1,
  maxLength: 32,
});

export const AmountType = Type.Object({
  value: MoneyType,
  currency: Type.Enum({ IDR: 'IDR' }),
});

export const PercentageType = Type.String({
  pattern: `^(100(\\.0{1,2})?|[0-9]{1,2}(\\.\\d{1,2})?)$`,
  minLength: 1,
  maxLength: 8,
});

// export function PercentageType(decimalPlaces: 2 | 4 = 2) {
//   return Type.String({
//     pattern: `^(100(\\.0{1,${decimalPlaces}})?|[0-9]{1,2}(\\.\\d{1,${decimalPlaces}})?)$`,
//     minLength: 1,
//     maxLength: 8,
//   });
// }

/**
 * The coarse profile category a user belongs to - which detail table holds
 * their profile row, and what crosses service boundaries in DTOs.
 *
 * Distinct from `ROLE` below: several roles can map to one category (both
 * ADMIN_SUPER and ADMIN are `ADMIN` here). Use `PROFILE_KIND_BY_ROLE` to go
 * from one to the other.
 */
export const UserRoleEnum = {
  ADMIN: 'ADMIN',
  AGENT: 'AGENT',
  MERCHANT: 'MERCHANT',
} as const;
export type UserRoleEnum = (typeof UserRoleEnum)[keyof typeof UserRoleEnum];

/**
 * Role names exactly as stored in `auth.Role.name`.
 *
 * Shared because every app reasons about roles: auth issues them, the dashboard
 * gates on them, and they travel inside the JWT. Modelled as a const object
 * rather than a TS enum so the derived type is a plain string-literal union -
 * values arriving as JSON (JWT claims, request bodies) are structurally
 * compatible with no cast, and Swagger / class-validator both accept the object
 * form.
 *
 * SYSTEM and SCHEDULER are machine principals: they have no profile row and
 * cannot sign in.
 */
export const ROLE = {
  SYSTEM: 'SYSTEM',
  SCHEDULER: 'SCHEDULER',
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  AGENT: 'AGENT',
  MERCHANT: 'MERCHANT',
} as const;
export type ROLE = (typeof ROLE)[keyof typeof ROLE];

/**
 * Which detail table holds a role's profile row.
 *
 * Legacy resolved this by substring-matching the role name
 * (`role.includes('MERCHANT')`, `includes('AGENT')`, else admin). That happens
 * to be right for today's names, but only by luck of the check order - a future
 * `MERCHANT_ADMIN` would resolve to the merchant table. Stated explicitly here
 * so the answer does not depend on how the names are spelled.
 *
 * SYSTEM and SCHEDULER are absent on purpose - they have no profile row.
 */
export const PROFILE_KIND_BY_ROLE = {
  [ROLE.SUPER_ADMIN]: UserRoleEnum.ADMIN,
  [ROLE.ADMIN]: UserRoleEnum.ADMIN,
  [ROLE.AGENT]: UserRoleEnum.AGENT,
  [ROLE.MERCHANT]: UserRoleEnum.MERCHANT,
} as const satisfies Partial<Record<ROLE, UserRoleEnum>>;

export const ProviderNameEnum = {
  INTERNAL: 'INTERNAL',
  MOTIONPAY: 'MOTIONPAY',
  TELEANJAR: 'TELEANJAR',
  JATELINDO: 'JATELINDO',
  SBI: 'SBI',
  NOBU: 'NOBU',
  // INACASH: 'INACASH',
  // PDNT1: 'PDNT1',
  // ZIPAY: 'ZIPAY',
  // PAKAIDONK: 'PAKAIDONK',
} as const;
export type ProviderNameEnum =
  (typeof ProviderNameEnum)[keyof typeof ProviderNameEnum];

/**
 * Providers in the enum that cannot carry real traffic yet, so activating one
 * and adding base fees would route merchants to a partner that cannot move the
 * money. `GET super-admin/provider-names` reports them as `integrated: false`,
 * and the frontend warns before activating one.
 *
 * - SBI: the payout route exists, but there is no `SBI_BASE_URL`, status
 *   checker or `uat-local` fake (`docs/upstream/sbi.md` §6).
 * - NOBU: auth and signature only. `PurchaseQrisService.route()` handles
 *   MOTIONPAY alone.
 *
 * Remove a name once it passes its UAT flow (B16 in
 * `docs/engine/new-task-backend.md`).
 */
export const PROVIDERS_NOT_YET_INTEGRATED: readonly ProviderNameEnum[] = [
  ProviderNameEnum.SBI,
  ProviderNameEnum.NOBU,
];

export const EWalletEnum = {
  DANA: 'DANA',
  GOPAY: 'GOPAY',
  OVO: 'OVO',
  SHOPEEPAY: 'SHOPEEPAY',
} as const;
export type EWalletEnum = (typeof EWalletEnum)[keyof typeof EWalletEnum];
export const isEwalletEnum = (bankCode: string): bankCode is EWalletEnum => {
  return Object.values(EWalletEnum).includes(bankCode as EWalletEnum);
};
export const BankEnum = {}; // In the future if each bank has its own fee
export type BankEnum = (typeof BankEnum)[keyof typeof BankEnum];

export const PaymentMethodNameEnum = {
  QRIS: 'QRIS',
  VIRTUALACCOUNT: 'VIRTUALACCOUNT',
  DIRECTEWALLET: 'DIRECTEWALLET',
  TRANSFERBANK: 'TRANSFERBANK',
  TRANSFEREWALLET_DANA: 'TRANSFEREWALLET_DANA',
  TRANSFEREWALLET_GOPAY: 'TRANSFEREWALLET_GOPAY',
  TRANSFEREWALLET_OVO: 'TRANSFEREWALLET_OVO',
  TRANSFEREWALLET_SHOPEEPAY: 'TRANSFEREWALLET_SHOPEEPAY',
} as const;
export type PaymentMethodNameEnum =
  (typeof PaymentMethodNameEnum)[keyof typeof PaymentMethodNameEnum];

/**
 * Whether a payment method is any of the per-wallet payout methods.
 *
 * Sibling of `isEwalletEnum`, which answers the same question about a *bank
 * code*. Both exist because the one-value `TRANSFEREWALLET` it replaced could be
 * compared directly, and a per-wallet split turns every such comparison into a
 * four-way test that is easy to write as a three-way test by accident.
 *
 * Derived from the enum rather than listing the four, so adding a fifth wallet
 * cannot leave this behind.
 */
export const isEWalletPaymentMethod = (
  paymentMethodName: string,
): paymentMethodName is PaymentMethodNameEnum =>
  paymentMethodName.startsWith('TRANSFEREWALLET');

/**
 * The payment methods a `PurchaseTransaction` can carry: those whose
 * `config.PaymentMethod.transactionTypes` is `{PURCHASE}`, as
 * `20261105200000_provider_and_payment_methods` seeds them. Every other method
 * is a payout rail.
 *
 * A hand copy of that column, because the reader that needs it cannot read the
 * table: `apps/settlement` deliberately has no config Prisma provider (its
 * `database.module.ts` budgets the connections). Settlement only ever claims
 * purchases, so its enqueuer uses this to keep a `'*'` `FOLLOW_UPSTREAM` policy
 * off the payout rails. A new purchase method goes here in the same change
 * that adds it to the enum and the migration.
 */
export const PURCHASE_PAYMENT_METHOD_NAMES = [
  PaymentMethodNameEnum.QRIS,
  PaymentMethodNameEnum.VIRTUALACCOUNT,
  PaymentMethodNameEnum.DIRECTEWALLET,
] as const satisfies readonly PaymentMethodNameEnum[];

/** Whether a payment method can carry a purchase. See `PURCHASE_PAYMENT_METHOD_NAMES`. */
export const isPurchasePaymentMethod = (paymentMethodName: string): boolean =>
  (PURCHASE_PAYMENT_METHOD_NAMES as readonly string[]).includes(
    paymentMethodName,
  );

export const paymentMethodByBankCode = (bankCode: string) => {
  switch (bankCode) {
    case EWalletEnum.DANA:
      return PaymentMethodNameEnum.TRANSFEREWALLET_DANA;
    case EWalletEnum.GOPAY:
      return PaymentMethodNameEnum.TRANSFEREWALLET_GOPAY;
    case EWalletEnum.OVO:
      return PaymentMethodNameEnum.TRANSFEREWALLET_OVO;
    case EWalletEnum.SHOPEEPAY:
      return PaymentMethodNameEnum.TRANSFEREWALLET_SHOPEEPAY;
    default:
      return PaymentMethodNameEnum.TRANSFERBANK;
  }
};

export const WithdrawPaymentMethodNameEnum = {
  TRANSFERBANK: 'TRANSFERBANK',
  USDT: 'USDT',
};
export type WithdrawPaymentMethodNameEnum =
  (typeof WithdrawPaymentMethodNameEnum)[keyof typeof WithdrawPaymentMethodNameEnum];

export const TransactionTypeEnum = {
  WITHDRAW: 'WITHDRAW',
  TOPUP: 'TOPUP',
  DISBURSEMENT: 'DISBURSEMENT',
  PURCHASE: 'PURCHASE',
} as const;
export type TransactionTypeEnum =
  (typeof TransactionTypeEnum)[keyof typeof TransactionTypeEnum];

export const MerchantSignatureStatusEnum = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type MerchantSignatureStatusEnum =
  (typeof MerchantSignatureStatusEnum)[keyof typeof MerchantSignatureStatusEnum];

/** Verbs the merchant Public API exposes. Part of the signed canonical string. */
export const HttpMethodEnum = {
  GET: 'GET',
  POST: 'POST',
} as const;
export type HttpMethodEnum =
  (typeof HttpMethodEnum)[keyof typeof HttpMethodEnum];
export const isHttpMethodEnum = (method: string): method is HttpMethodEnum => {
  return Object.values(HttpMethodEnum).includes(method as HttpMethodEnum);
};

export const TransactionStatusEnum = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
} as const;
export type TransactionStatusEnum =
  (typeof TransactionStatusEnum)[keyof typeof TransactionStatusEnum];

export const FeeTypeEnum = {
  AGENT: 'AGENT',
  INTERNAL: 'INTERNAL',
  PROVIDER: 'PROVIDER',
  MERCHANT: 'MERCHANT',
} as const;
export type FeeTypeEnum = (typeof FeeTypeEnum)[keyof typeof FeeTypeEnum];

export const SettlementRunStatusEnum = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  DONE: 'DONE',
  FAILED: 'FAILED',
} as const;
export type SettlementRunStatusEnum =
  (typeof SettlementRunStatusEnum)[keyof typeof SettlementRunStatusEnum];

export const SettlementModeEnum = {
  INSTANT: 'INSTANT',
  FOLLOW_UPSTREAM: 'FOLLOW_UPSTREAM',
  FIXED_DELAY: 'FIXED_DELAY',
  SCHEDULED: 'SCHEDULED',
} as const;
export type SettlementModeEnum =
  (typeof SettlementModeEnum)[keyof typeof SettlementModeEnum];
