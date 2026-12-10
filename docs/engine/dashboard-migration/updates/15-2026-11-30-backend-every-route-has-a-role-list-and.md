## Update — 2026-11-30 backend: every route has a role list, and every read is scoped to the caller

A backend change in `apps/dashboard`, the first three tasks of [new-task-backend.md](../../new-task-backend.md) (B1–B3). It settles D3 and D29. Each role list was checked against what the frontend calls for each role, at frontend `9d15eaf`: **the frontend needs no change.**

**B1 — reads are limited to the caller.**
- New `CallerScopeService` (`apps/dashboard/src/auth/scope/`, provided by the global `AuthModule`):
  - SUPER_ADMIN and ADMIN see everything;
  - a MERCHANT sees itself;
  - an AGENT sees itself and every merchant it holds a live `AgentShareholder` row in.
- Controllers call it, then pass the result to services that stay unaware of who is asking:
  - **lists** (`transactions/purchase`, `/topup`, `/disbursement`, `/withdraw`) come back limited to the caller's set. A `merchantId` filter outside that set is a 403, not an empty list;
  - **single records** (`merchant-detail/:userId`, `merchant/:merchantId/config`, `balance/merchant/:merchantId`, `agent-detail/:userId`, `agent/:agentId/merchants`, `balance/agent/:agentId`) are a 403 for anyone else's id;
  - **`agent-detail/dropdown`** lists, for a MERCHANT, the agents holding a share in it, and for an AGENT, itself and its co-shareholders. The merchant detail and merchant config pages name shareholders from it.
- **Withdrawals** key on the holder's `userId`, so an AGENT also sees its own.

**B2 — every route has a role list.**
- Nine purpose-named lists in `auth.constant.ts`: `DASHBOARD_ROLES`, `AGENT_ADMIN_ROLES`, `AGENT_READ_ROLES`, `MERCHANT_ADMIN_ROLES`, `MERCHANT_TERMS_ROLES`, `TRANSACTION_OPERATOR_ROLES`, `BALANCE_AGGREGATE_ROLES`, `BASE_FEE_READ_ROLES` and `MERCHANT_INTEGRATION_ROLES`. They sit alongside `MERCHANT_REGISTRAR_ROLES`. D9 maps them to routes.
- Admin-only now:
  - every approve, reject, resend-callback, refresh-status and notify-merchant action;
  - the settlement screens;
  - the three aggregate balances, including INTERNAL profit;
  - fee and shareholder writes;
  - agent and merchant edits;
  - the full merchant list and dropdown.
- `merchant-signature/*` is MERCHANT-only.
- `auth/roles-coverage.spec.ts` loads every controller and fails on a route with no role list. Only `AuthController`, `AppController` and `HealthController` are exempt.

**B3 — merchants are registered by admins only.**
- `MERCHANT_REGISTRAR_ROLES` is `[SUPER_ADMIN, ADMIN]`. AGENT is removed, as decided, and an AGENT gets a 403.
- `registerMerchant` no longer writes the registrar a 0% `AgentShareholder` row; no registrar can be an agent now. A new merchant starts with no shareholders, and an admin adds them. Merchants an agent registered earlier keep their row.

**For the frontend:**
- **Nothing required.** No screen calls a route that its role is now refused.
- The 2026-11-29 block's "Create Merchant for ADMIN returns 403" is fixed: ADMIN can register now.
- **One optional follow-up:** `GET fee/config` still admits MERCHANT, only because the merchant config page's provider tab loads it for every role (`useProviders()` in `config-merchant-provider/index.tsx`). Load it for admins only, and the backend can then drop MERCHANT from `BASE_FEE_READ_ROLES`, so merchants stop seeing every provider's base rates.

**Verified:**
- `tsc` clean on `apps/dashboard`; ESLint and Prettier clean on every changed file.
- New specs: `caller-scope.service.spec.ts` (19 tests) and `roles-coverage.spec.ts` (2). Reverting one controller's gate makes the coverage spec fail and name its routes.
- **The `apps/uat-local` harness was updated but not run.** Its suites need the running local stack. It used the `agentinternal` agent token for admin work: registering merchants, posting fees and shareholders, and reading merchant config. That now uses the super admin. `05.merchant-fee` now asserts no extra shareholder row, and `base-fee.spec.ts` now expects an AGENT to get a 403 from `fee/config`. All edited suites compile; without the stack they only fail with `ECONNREFUSED`.

---
