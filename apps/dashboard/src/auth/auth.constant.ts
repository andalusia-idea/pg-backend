import { ROLE } from '@app/microservice';

/**
 * `ROLE` and `PROFILE_KIND_BY_ROLE` moved to `@app/microservice` - every app
 * reasons about roles, so they belong with the other shared domain enums.
 * Re-exported here so existing imports inside this app keep working.
 */
export { ROLE, PROFILE_KIND_BY_ROLE } from '@app/microservice';

/** Key under which the authenticated principal is stored in CLS. */
export const CLS_AUTH_INFO_KEY = 'authInfo';

/*
 * Who may call which route.
 *
 * Every dashboard route carries one of the lists below in `@Roles()`, which
 * `RolesGuard` enforces. Each list is named for what it permits rather than for
 * who is in it, so that widening one does not silently widen another - several
 * hold the same two roles today and are still kept apart.
 *
 * `RolesGuard` lets SUPER_ADMIN through every `@Roles()`, so a list that omits
 * it does not exclude it. The lists still name SUPER_ADMIN where it is meant to
 * be there, so they read as the intended access rather than the guard's rules.
 *
 * A role list decides whether a role may call a route at all. Which rows it
 * then gets back is `CallerScopeService`'s job - a MERCHANT on a route open to
 * all four roles still only sees itself.
 */

/**
 * Every role that signs in to the dashboard.
 *
 * Keeps machine principals (`SYSTEM`, `SCHEDULER`) off routes meant for people,
 * and is the list for routes every person may call. Data on those routes is
 * still narrowed per caller by `CallerScopeService`.
 */
export const DASHBOARD_ROLES: ROLE[] = [
  ROLE.SUPER_ADMIN,
  ROLE.ADMIN,
  ROLE.AGENT,
  ROLE.MERCHANT,
];

/**
 * Roles permitted to register a merchant.
 *
 * Decided 2026-11-29 (D29 part 3): merchants are registered by an admin, never
 * by an agent. Agents used to do it - the internal team signed in as an
 * "AgentInternal" agent - which is why `registerMerchant` once gave the
 * registrar a 0% `AgentShareholder` row. With agents out, a new merchant starts
 * with no shareholders; an admin adds them on the merchant's shareholder tab.
 */
export const MERCHANT_REGISTRAR_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/** Roles permitted to administer agents: register, list and edit them. */
export const AGENT_ADMIN_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/**
 * Roles permitted to read one agent's records - its detail, its balance and
 * the merchants it holds a share in. An AGENT only ever gets its own
 * (`CallerScopeService.assertCanReadAgent`).
 */
export const AGENT_READ_ROLES: ROLE[] = [
  ROLE.SUPER_ADMIN,
  ROLE.ADMIN,
  ROLE.AGENT,
];

/** Roles permitted to list every merchant and to edit a merchant's details. */
export const MERCHANT_ADMIN_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/**
 * Roles permitted to write a merchant's commercial terms.
 *
 * Named separately from `AGENT_ADMIN_ROLES` despite listing the same two, so
 * that widening one does not silently widen the other. The exclusions are the
 * point: an AGENT must not set the fees it earns a share of, and a MERCHANT
 * must not set the terms on which we advance it money - a merchant who could
 * put itself on `INSTANT` would be writing itself a credit line.
 */
export const MERCHANT_TERMS_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/**
 * Roles permitted to act on a transaction rather than read it: approve or
 * reject a top-up or a withdrawal, resend a callback, re-poll a provider,
 * re-notify a merchant - and the settlement screens, which list every
 * merchant's money at once.
 */
export const TRANSACTION_OPERATOR_ROLES: ROLE[] = [
  ROLE.SUPER_ADMIN,
  ROLE.ADMIN,
];

/**
 * Roles permitted to request a top-up of their own balance.
 *
 * MERCHANT only: `TopUpTransaction` has a `merchantId` and no other holder, and
 * the frontend shows the top-up form to merchants alone. The top-up is always
 * for the caller's own merchant, never one named in the body.
 *
 * `RolesGuard` lets SUPER_ADMIN through regardless, and a super admin has no
 * merchant balance to top up, so `TopupService.create` refuses every role but
 * MERCHANT itself.
 */
export const TOPUP_REQUESTER_ROLES: ROLE[] = [ROLE.MERCHANT];

/**
 * Roles permitted to withdraw their own available balance.
 *
 * `WithdrawTransaction` is keyed by `userId` + `userRole`, so an AGENT can hold
 * one as well as a MERCHANT, and the frontend shows the form to both. The
 * holder is always the caller. As with top-ups, `WithdrawService.create`
 * refuses the admin roles `RolesGuard` lets through.
 */
export const WITHDRAW_REQUESTER_ROLES: ROLE[] = [ROLE.AGENT, ROLE.MERCHANT];

/**
 * Roles permitted to read totals across every holder of a kind, including the
 * INTERNAL holder - the house's own profit.
 */
export const BALANCE_AGGREGATE_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/**
 * Roles permitted to correct a holder's balance by hand (B12), and to read
 * the history of those corrections.
 *
 * Named apart from `BALANCE_AGGREGATE_ROLES` although it lists the same two:
 * widening who may read totals must never widen who may change them.
 */
export const BALANCE_ADJUSTMENT_ROLES: ROLE[] = [ROLE.SUPER_ADMIN, ROLE.ADMIN];

/**
 * Roles permitted to read `GET fee/config`: every provider's base fee.
 *
 * MERCHANT is here only because the frontend's merchant config page loads this
 * list for every role, as the fallback it shows a merchant with no fees yet
 * (`config-merchant-provider/index.tsx`). Refusing it would put a 403 on that
 * page. It does mean a merchant can read every provider's base rates, so drop
 * MERCHANT once the frontend loads the list for admins only.
 */
export const BASE_FEE_READ_ROLES: ROLE[] = [
  ROLE.SUPER_ADMIN,
  ROLE.ADMIN,
  ROLE.MERCHANT,
];

/**
 * Roles permitted to manage a merchant's API integration - its secret key,
 * webhook URL and allowed IPs. Every route acts on the caller's own merchant.
 */
export const MERCHANT_INTEGRATION_ROLES: ROLE[] = [ROLE.MERCHANT];
