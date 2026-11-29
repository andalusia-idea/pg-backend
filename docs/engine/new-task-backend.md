# Backend Tasks for a Complete Dashboard Integration

**As of:** 2026-11-29 · **Backend:** `pg-backend` `79ed2bf` (with `dashboard-migration.md` still uncommitted) · **Frontend:** `PG-Dashboard` `cdb3dcb`

**Progress:** B1, B2 and B3 done on 2026-11-30, checked against frontend `9d15eaf`. 27 tasks remain. Each finished task has a ✅ block under its heading with what was built and where it differs from the plan.

Everything `apps/dashboard` (and, where it reaches the dashboard, `apps/settlement`/`apps/transaction`) still has to do for the frontend to work end to end against the real backend.

**How this list was built:**
- every HTTP call in the frontend's `src/api/*.ts` (66 to the backend, plus 3 to the frontend's own mock and 4 to an external region API) was matched against every route in `apps/dashboard/src/**/*.controller.ts`;
- each matched route was read for stubs, role gates and caller scoping;
- the open items in `docs/engine/dashboard-migration.md` (§2, §5 decisions, §7) and `docs/batch/settlement-batching-implementation.md` (Steps 12–14) were added.

The full call-by-call matrix is in [Appendix A](#appendix-a--every-frontend-call-against-the-backend).

**Priority:**
- **P0:** wrong or unsafe today on a screen the frontend already ships. Fix before production.
- **P1:** a feature the frontend already calls or shows. It fails, or does nothing, until built.
- **P2:** backlog, a decision, or hygiene.

---

## Summary

| | Count | What it means |
|---|---|---|
| Frontend calls to the backend | 66 | The whole surface, from `src/api/*.ts` |
| ✅ Route exists and works | 47 | Shape checked in earlier passes (`dashboard-migration.md` §2) |
| 🟡 Route exists but is a no-op stub | 9 | Answers success, writes nothing |
| ❌ No route at all | 10 | 404 today (4 of them are reconciliation, out of dashboard scope per D5) |
| Backend route nothing calls | 1 | `GET merchant/:merchantId/interval` (leftover) |

**Done 2026-11-30, the three P0s:**
- **B1:** every read is limited to the caller. A MERCHANT sees itself, an AGENT itself and its merchants; anyone else's id is a 403.
- **B2:** every route has a role list, and a spec fails if a new route doesn't.
- **B3:** only SUPER_ADMIN and ADMIN register merchants.

The biggest gaps left, in order:

1. **Money flows the frontend already shows don't exist (B4–B7, P1).** Top-up create/approve/reject and withdrawal create are missing. Withdrawal approve/reject are stubs.
2. **Six admin actions on transactions are stubs (B9, P1).** Resend callback, refresh status and notify merchant, for purchases and disbursements.
3. **No file upload (B13, P1).** Merchant KTP and NIB/SIUP documents are stored as the file's *name* only.
4. **Two self-service routes the frontend already calls (B11, P1):** change password and edit profile (D36).

### All tasks at a glance

| # | Task | Priority | Area | Status |
|---|---|---|---|---|
| B1 | Scope every read and write to the caller | P0 | Authorization | ✅ Done 2026-11-30 |
| B2 | Put `@Roles()` on every dashboard route | P0 | Authorization | ✅ Done 2026-11-30 |
| B3 | Fix `MERCHANT_REGISTRAR_ROLES` (ADMIN in, AGENT decision) | P0 | Authorization | ✅ Done 2026-11-30 |
| B4 | `POST transactions/topup` (create) | P1 | Missing route | Open |
| B5 | `POST transactions/topup/approve` and `/reject` | P1 | Missing route | Open |
| B6 | `POST transactions/withdraw` (create), and settle D21's contract | P1 | Missing route | Open |
| B7 | `POST transactions/withdraw/approve` and `/reject` (stubs) | P1 | Stub | Open |
| B8 | `POST settlement/settle` (stub): decide, then remove or wire to the engine | P1 | Stub | Open |
| B9 | Purchase/disbursement resend-callback, refresh-status, notify-merchant (stubs) | P1 | Stub | Open |
| B10 | Resolve payouts that stay PENDING (status inquiry or manual resolve) | P1 | Missing feature | Open |
| B11 | `POST user/change-password` and `PATCH user/profile` (D36) | P1 | Missing route | Open |
| B12 | Manual balance adjustment (D22, Step 12) | P1 | Missing feature | Open |
| B13 | File upload and storage for merchant documents and top-up receipts | P1 | Missing feature | Open |
| B14 | Settlement: honour a method's own policy under a non-`FOLLOW_UPSTREAM` `'*'` (D34) | P1 | Settlement correctness | Open |
| B15 | Settlement: resolve a provider per run before a second QRIS provider goes live | P1 | Settlement correctness | Open |
| B16 | Finish SBI and NOBU before they can be activated | P1 | New providers | Open |
| B17 | Split `GET permissions` into management and "mine" (D8) | P2 | Contract | Open |
| B18 | Settlement run/batch history read endpoints | P2 | Missing feature | Open |
| B19 | Excel export (Step 13) and statement comparison (Step 14) | P2 | Missing feature | Open |
| B20 | Reconciliation app (D5): the four calls the frontend makes | P2 | Out of dashboard scope | Open |
| B21 | Merchant-scoped read of its own settlement terms (D33 question 1) | P2 | Decision + route | Open |
| B22 | Retire or remove a mistaken settlement-policy row (D33 question 2) | P2 | Decision + route | Open |
| B23 | Allow clearing a merchant's shareholders to none? (D31 question) | P2 | Decision | Open |
| B24 | Endpoint that lists `ProviderNameEnum` | P2 | Contract | Open |
| B25 | Refuse retiring a provider that still has in-force windows | P2 | Guard | Open |
| B26 | Restrict the `'*'` `FOLLOW_UPSTREAM` fan-out to purchase methods | P2 | Settlement noise | Open |
| B27 | Should the policy POST refuse non-purchase methods? | P2 | Decision | Open |
| B28 | Notifications: build an endpoint, or agree the bell goes | P2 | Decision | Open |
| B29 | Business-day calendar (`businessDaysOnly`) | P2 | Missing feature | Open |
| B30 | Small fixes and doc hygiene | P2 | Hygiene | Open |

---

## P0 — before production

### B1. Scope every read and write to the caller

> **✅ Done 2026-11-30.**
>
> - **What was built:** `CallerScopeService` (`apps/dashboard/src/auth/scope/caller-scope.service.ts`), provided by the global `AuthModule`.
>   - Controllers call it and pass the result to their services, which stay unaware of the caller.
>   - Lists take a narrowed id array, applied even when empty.
>   - Single records get a 403 for anyone else's id, whether or not the id exists.
> - **Tests:** `caller-scope.service.spec.ts` (19 tests) covers each role, the 403s, an agent with no merchants (an empty list, not everything), and withdrawals including the agent itself.
> - **Differences from the plan below:**
>   - `GET merchant-detail` and `merchant-detail/dropdown` became admin-only (B2) instead of agent-scoped. The frontend only calls them for admins; an agent's merchant list comes from `agent/:agentId/merchants`.
>   - `GET merchant/:merchantId/config` is also readable by an AGENT for its own merchants, because the merchant detail page loads it for every role.
>   - `GET agent-detail/dropdown` is scoped too: a MERCHANT gets the agents holding a share in it, and an AGENT gets itself and its co-shareholders.
>   - The create routes (`POST transactions/topup`, `/withdraw`) don't exist yet. B4 and B6 must take the holder from the token, as the table says.

- **Why:** the frontend picks a merchant's or agent's own data by sending their id. Examples:
  - `balance/merchant/${userProfile.userId}` on Home;
  - an agent's own merchants from `agent/${userId}/merchants`, then the chosen `merchantId` as a list filter (`src/pages/transaction/purchase/index.tsx`).

  The backend trusts whatever arrives. Any logged-in MERCHANT or AGENT can read another merchant's transactions, balance, detail and fee config by changing one number. No service under `apps/dashboard/src/modules` reads the caller except `user` and `merchant-signature`.
- **Today:**
  - `FilterTransactionDto.merchantId` is optional, so a MERCHANT token with no filter gets every merchant's rows.
  - `balance/merchant/:merchantId` and `balance/agent/:agentId` read the id from the path only.
- **Build:** one shared helper that resolves the caller's scope from `AuthInfoDto` (`userId`, `role`), applied in every service below.
  - **SUPER_ADMIN, ADMIN:** everything; filters as sent.
  - **MERCHANT:** force `merchantId = userId` on lists. Answer 403 when a path id is not their own. Withdrawals key on `userId`, so the same rule applies there.
  - **AGENT:** only merchants that have an `AgentShareholder` row for this agent, plus the agent's own rows. That covers its own balance and its own withdrawals, which key on `userId` + role. A `merchantId` filter outside that set is a 403. An absent filter means "all of mine", not "all".

| Endpoint | MERCHANT | AGENT |
|---|---|---|
| `GET transactions/purchase`, `/topup`, `/disbursement` | own `merchantId` only | own merchants only |
| `GET transactions/withdraw` | own `userId` only | own merchants and own `userId` |
| `GET settlement/settled`, `/unsettled` | — (admin screen, see B2) | — |
| `GET balance/merchant/:merchantId` | own id only | own merchants only |
| `GET balance/agent/:agentId` | — | own id only |
| `GET merchant-detail`, `/dropdown` | — | own merchants only |
| `GET merchant-detail/:userId` | own id only | own merchants only |
| `GET agent-detail/:userId`, `agent/:agentId/merchants` | — | own id only |
| `GET merchant/:merchantId/config` | own id only, read | — |
| `POST transactions/topup`, `/withdraw` (B4, B6) | holder from the token, not the body's `userId` | holder from the token |

- **Done when:** for each row, a test calls the route with another holder's id and gets a 403, or an empty scoped list for an absent filter. The frontend needs no change.
- **Refs:** D3, D9 (`dashboard-migration.md` §5).

### B2. Put `@Roles()` on every dashboard route

> **✅ Done 2026-11-30.**
>
> - **What was built:** every route in `apps/dashboard` carries a `@Roles()` list, on the handler or its controller. The lists are nine purpose-named constants in `auth/auth.constant.ts`, plus `MERCHANT_REGISTRAR_ROLES` (B3).
> - **Tests:** `auth/roles-coverage.spec.ts` loads every controller and fails on any route without a list. Only `AuthController`, `AppController` and `HealthController` are exempt.
> - **Each list was checked against what the frontend calls for each role** (frontend `9d15eaf`). The table below is what is enforced; it differs from the original proposal in four places, marked **(changed)**.
> - **One follow-up left:** `fee/config` keeps MERCHANT until the frontend's merchant config page loads it for admins only. See B30.

- **Why:** `RolesGuard` is registered (`apps/dashboard/src/app/app.module.ts:86`), but most routes carry only `@CheckPolicies()`, which nothing reads. So any logged-in user can:
  - approve or reject transactions;
  - change merchant fees and shareholders;
  - update any agent or merchant detail;
  - read the INTERNAL profit aggregate;
  - call `settlement/settle`.

  The frontend hides these from the wrong roles, which is not protection.
- **Build:** add `@Roles()` per the table below, which follows what the frontend shows each role. Use or extend the named role lists in `auth/auth.constant.ts` instead of inline arrays. `MERCHANT_TERMS_ROLES` is a good model: it is named separately so widening one list doesn't widen another.

| Route(s) | Roles enforced (list) |
|---|---|
| `agent-detail`, `agent-detail/update/:userId` | SUPER_ADMIN, ADMIN (`AGENT_ADMIN_ROLES`) |
| `agent-detail/dropdown` | all four, scoped (`DASHBOARD_ROLES`) **(changed:** the merchant detail and config pages name shareholders from it for every role) |
| `agent-detail/:userId`, `agent/:agentId/merchants`, `balance/agent/:agentId` | SUPER_ADMIN, ADMIN, AGENT, scoped (`AGENT_READ_ROLES`) |
| `merchant-detail`, `merchant-detail/dropdown` | SUPER_ADMIN, ADMIN (`MERCHANT_ADMIN_ROLES`) **(changed:** the frontend only calls them for admins) |
| `merchant-detail/:userId`, `balance/merchant/:merchantId` | all four, scoped (`DASHBOARD_ROLES`) |
| `merchant-detail/update/:userId`, `merchant/:merchantId/interval` | SUPER_ADMIN, ADMIN (`MERCHANT_ADMIN_ROLES`) |
| `merchant-signature/*` | MERCHANT (`MERCHANT_INTEGRATION_ROLES`) |
| `merchant/:merchantId/config` | all four, scoped, read (`DASHBOARD_ROLES`) **(changed:** an AGENT's merchant detail page loads it too) |
| `merchant/:merchantId/provider`, `/agent-shareholder`, `/settlement-policy` | SUPER_ADMIN, ADMIN (`MERCHANT_TERMS_ROLES`) |
| `fee/config` | SUPER_ADMIN, ADMIN, MERCHANT (`BASE_FEE_READ_ROLES`) **(changed, temporary:** the merchant config page loads it for every role; see B30) |
| `balance/aggregate/internal`, `/merchant`, `/agent` | SUPER_ADMIN, ADMIN (`BALANCE_AGGREGATE_ROLES`) |
| `transactions/*` list routes | all four, scoped (`DASHBOARD_ROLES`) |
| `transactions/*/resend-callback`, `/refresh-status`, `/notify-merchant`, `transactions/withdraw/approve`, `/reject`, `settlement/*` | SUPER_ADMIN, ADMIN (`TRANSACTION_OPERATOR_ROLES`) |
| `transactions/topup/approve`, `/reject` (B5, not built) | `TRANSACTION_OPERATOR_ROLES`, when built |
| `transactions/topup`, `transactions/withdraw` (create; B4, B6, not built) | MERCHANT, AGENT, holder from the token (and admins, if they create on someone's behalf: decide) |
| `common/div`, `permissions`, `permissions/:id`, `user/profile` | all four (`DASHBOARD_ROLES`; keeps machine principals out). See B17 for `permissions` |
| `auth-info` | none, exempt: any signed-in caller, echoing its own token |

- **Done when:** each route has a role gate, and a test shows a wrong-role token gets 403.
- **Refs:** D3 and D9, both brought up to date on 2026-11-30.

### B3. Fix `MERCHANT_REGISTRAR_ROLES`

> **✅ Done 2026-11-30.** Decided: agents can no longer register merchants.
>
> - **The role list:** `MERCHANT_REGISTRAR_ROLES` is `[ROLE.SUPER_ADMIN, ROLE.ADMIN]`. An AGENT gets a 403.
> - **The service:** `registerMerchant` lost its `registrarIsAgent` branch and its `authInfo` parameter. No registrar can be an agent now, so no 0% `AgentShareholder` row is written; an admin adds shareholders on the shareholder tab. Merchants an agent registered earlier keep their row. The stale `RolesGuard` comment about that branch is gone too.
> - **UAT harness:** `apps/uat-local` registered merchants, posted fees and shareholders, and read config as `agentinternal`. Those calls now use the super admin. `05.merchant-fee` now asserts there is no extra shareholder row, and `base-fee.spec.ts` now expects an AGENT to get a 403 from `fee/config`. The suites compile but weren't run: they need the local stack.

- **Why:**
  - The frontend moved Create Merchant from AGENT to SUPER_ADMIN/ADMIN (`cdb3dcb`).
  - `POST user/admin/register-merchant` is `@Roles(...MERCHANT_REGISTRAR_ROLES)`, and that list is `[ROLE.AGENT]` (`auth/auth.constant.ts:19`).
  - SUPER_ADMIN passes as `RolesGuard`'s wildcard; ADMIN gets a 403.
- **Build:**
  - Add `ROLE.ADMIN`.
  - **Decide whether `ROLE.AGENT` stays.** The frontend's decision is that agents no longer register merchants. If so, the list is `[ROLE.ADMIN]`; otherwise an agent can still register through the API.
- **Already right:** `registerMerchant` only adds the 0% `AgentShareholder` when the caller has a `config.Agent` row, so an ADMIN-registered merchant gets none, the same as a SUPER_ADMIN-registered one.
- **If AGENT is dropped:**
  - The comment above `registrarIsAgent` ("Merchants are onboarded by their agent…") becomes historical.
  - `agentinternal@pg.id` is no longer needed for registration.
- **Done when:** an ADMIN token registers a merchant, and an AGENT token gets the answer you decided on.
- **Refs:** D29 part 3, row 5.

---

## P1 — features the frontend already calls

### B4. `POST transactions/topup` (create)

- **Frontend:** `createTransactionTopUp()` in `src/api/transaction-top-up.api.ts:6`, from the Top-up page's create form, open to every role.
- **Contract the frontend sends:** `CreateTopUp = { userId: number, receiptImage: string, nominal: number }`.
- **Today:** no route (row 31).
- **Build:**
  1. **Holder:** take it from the token (B1), not from `userId`.
  2. **Fee split:** compute it from the merchant's fee config. Top-ups route to `INTERNAL`, `TRANSFERBANK` + `TOPUP` (`common/div?div=PROVIDER_TOPUP` returns only `INTERNAL`). The fee calculation is the dependency that kept this unported (§7). Port it once and share it with B6.
  3. **Rows:** write a PENDING `TopUpTransaction` plus its `TopupFeeDetail` rows, with `systemReference` from `generateSystemReference`.
  4. **Balance:** none. Money only moves on approve (B5).
- **Decide:**
  - **`receiptImage` is a free string today.** It should be an uploaded object key (B13).
  - **Agents:** `TopUpTransaction` has `merchantId` only. Can an AGENT top up its own balance? If yes, the table needs a holder like `WithdrawTransaction`'s `userId` + role. If no, refuse AGENT with a 403 and the frontend hides the form for agents.
- **Done when:** a merchant creates a top-up, it lists as PENDING with its fee breakdown, and no balance moves.

### B5. `POST transactions/topup/approve` and `POST transactions/topup/reject`

- **Frontend:** `approveTransactionTopUp()` / `rejectTransactionTopUp()` in `src/api/transaction-top-up.api.ts:12,18`. The buttons are admin-only.
- **Contract:** `StatusTopUp = { topupId: number }` for both.
- **Today:** neither route exists (rows 32, 33).
- **Build:**
  - **Approve:** in one transaction, set the status, then post the credit legs through `BalanceService.post()` (`BalanceReasonEnum.TOPUP_APPROVED`, `BalanceSourceTypeEnum.TOPUP`). Follow `disbursement-common.service.ts`. Refuse anything not PENDING.
  - **Reject:** status only, with no ledger write; a top-up moved no money. Refuse anything not PENDING.
  - **Status values:** decide which `TransactionStatusEnum` each ends in. Likely `SUCCESS` for approve, and `FAILED` or `CANCELLED` for reject. The frontend's status tabs use the same five values.
- **Done when:** approve credits the right buckets once (a second approve is refused); reject moves nothing; both are admin-only (B2).

### B6. `POST transactions/withdraw` (create), and settle D21's contract

- **Frontend:** `createTransactionWithdrawal()` in `src/api/transaction-withdrawal.api.ts:6`, from the Withdrawal page's bank and USDT tabs, for merchants and agents.
- **Contract the frontend sends today:** `CreateWithdrawal = { userId: number, nominal: number, withdrawMethod: "BANK" | "USDT", bankName?: string, accountNumber?: string }`. That is provisional (D21).
- **Today:** no route (row 35).
- **Decide the contract first (D21).** The schema already has the answer to most of it:
  - **`withdrawMethod`** maps to `WithdrawTransaction.paymentMethodName` (`TRANSFERBANK` or `USDT`). Pick one name for the wire; the frontend will follow.
  - **The bank:** the frontend sends a display name (`bankName`), while the table stores `bankCode` (a `config.Bank` code). Ask for `bankCode`. The bank dropdown already has it from `common/div?div=BANK`.
  - **`accountHolderName`** isn't sent. If the bank-inquiry name is recorded, as on disbursement, say so in the contract.
  - **USDT collects no address by design.** It is always approved manually (B7).
- **Build:**
  - The holder comes from the token (B1).
  - Fee split as in B4. For a withdrawal, `netNominal` is `nominal` plus fees.
  - Reserve `netNominal` from AVAILABLE with `BalanceService.reserve()`, lock-and-check in one statement as disbursement does.
  - Write a PENDING `WithdrawTransaction`. Refuse with a clear 422 when AVAILABLE is short.
  - Add a server-side account number rule matching the frontend's `^\d{8,17}$`.
- **Done when:**
  - a bank withdrawal reserves `netNominal` and lists as PENDING;
  - an insufficient balance is refused with no row written;
  - USDT needs no bank fields.

### B7. `POST transactions/withdraw/approve` and `/reject` (stubs)

- **Frontend:** `approveTransactionWithdrawal()` / `rejectTransactionWithdrawal()` (`src/api/transaction-withdrawal.api.ts:12,18`), admin-only buttons.
- **Contract:**
  - approve: `StatusWithdrawal = { withdrawalId: string, approvalMethod?: "API" | "MANUAL" }`;
  - reject: `{ withdrawalId: string }`.
- **Today:** both answer success and write nothing (rows 40, 41; `withdraw.service.ts`). `StatusWithdrawalDto` has no `approvalMethod`, so it is silently stripped.
- **Build:**
  - **Approve:**
    - Add `approvalMethod` to the DTO.
    - `API` sends the payout through a provider, as a disbursement does, completing or failing via `BalanceService`. Refuse `API` for USDT.
    - `MANUAL` records that the admin paid it outside the system, and posts the completion (RESERVED → out).
  - **Reject:** if B6 reserves money on create, reject must **release the reservation** (RESERVED → AVAILABLE), not just flip the status. Row 41's "status only" predates B6's reserve.
  - **Ids:** every transaction id is an `Int`, but the DTO takes a string. Accept the numeric id (or the `systemReference`) and say which.
- **Done when:**
  - API approve pays out and settles the reservation;
  - manual approve settles it;
  - reject returns it;
  - each is idempotent and refuses non-PENDING rows.

### B8. `POST settlement/settle` (stub): decide, then remove or wire to the engine

- **Frontend:** `settleUnsettledData()` (`src/api/settlement.api.ts:36`), the single-row and bulk "Settle" on the Unsettled tab. The frontend already warns it's a test action.
- **Contract:** `SettleUnsettledBody = { ids: string[] }`.
- **Today:** a no-op (row 48).
- **Don't build it as written.** The row says "stamp `settlementAt`", but `apps/settlement` already does that as part of a settlement run, together with the PENDING → AVAILABLE balance posting (`apps/settlement/src/settlement/settlement.service.ts`). Stamping the column by hand would move a purchase to "settled" with no money moving.
- **Decide:**
  - **Option a:** remove the route, and the frontend removes the button. Settlement is automatic.
  - **Option b:** turn it into "settle this merchant now". Enqueue a `SettlementRun` for the merchant with `dueAt = now`, and let the engine do the rest, respecting its policy.
- **Done when:** a decision is recorded and the route either is gone or enqueues a real run.

### B9. Purchase and disbursement resend-callback, refresh-status and notify-merchant (stubs)

- **Frontend:** the admin action buttons on the Purchase and Disbursement lists (`src/api/transaction-purchase.api.ts:20–32`, `transaction-disbursement.api.ts:20–32`).
- **Contract:** `{ purchaseId: string }` / `{ disbursementId: string }`.
- **Today:** all six answer success and do nothing (rows 42–47; `purchase.service.ts`, `disbursement.service.ts`).
- **Build:** these act on provider and merchant integrations that live in `apps/transaction`. Expose them there, or in a shared lib the dashboard can call. The dashboard has no TCP client.
  - **`refresh-status`:** ask the provider for the current status, and apply it through the same code path as a callback. For payouts this is B10's status inquiry.
  - **`resend-callback`:** re-run our processing of the provider's last callback. Define what that means per provider, or drop it if `refresh-status` covers it.
  - **`notify-merchant`:** re-send our webhook to the merchant's `payinUrl` / `payoutUrl`, signed as usual.
- **Ids:** same Int-versus-string question as B7.
- **Done when:** each action has a real effect and an audit trail, or is removed together with its button.

### B10. Resolve payouts that stay PENDING

- **Why:**
  - Since `f9a5a88`, a payout the provider can't confirm keeps its reservation while PENDING. Those are Jatelindo `A01`/`E99`/`E18`, and SBI `08`/`94`/`98` since `7bd58d8`.
  - That is correct, but if no terminal callback ever comes, the money stays in RESERVED for good.
  - Nothing in `apps/dashboard` can check, resolve or release it. The backend only logs "Payout callback is not terminal; reservation stays held".
- **Build:**
  1. A provider status inquiry per payout provider. This is the disbursement `refresh-status` of B9; SBI's doc §7 warns its HTTP-GET status call differs from a send only by a missing `qty`.
  2. A manual resolve for an admin, marking SUCCESS or FAILED with a mandatory reason. It goes through `BalanceService` and keeps an audit trail.
  3. Optional: a "payouts PENDING longer than N hours" list for the admin.
- **Done when:** an admin can bring any PENDING payout to a terminal state, and the reservation follows.

### B11. `POST user/change-password` and `PATCH user/profile` (D36)

- **Frontend:**
  - `changeMyPassword()` and `updateMyProfile()` (`src/api/user.api.ts:11,15`), on My Profile.
  - The frontend currently shows these forms unconditionally (`cdb3dcb`), so against the real backend they answer 404. The frontend is asked to gate them until this lands.
- **Contract:**
  - `POST user/change-password`: `{ currentPassword: string, newPassword: string }`. Success is `ResponseDto<null>`.
  - `PATCH user/profile`: `{ name: string, email: string }`. It returns the same `ProfileDto` as `GET user/profile`.
- **Build, with the 2026-11-29 corrections in `dashboard-migration.md` §2.9 and D36:**
  - **Scope:** both act on the caller's own row only (`authInfo.userId`).
  - **A wrong current password:** check `currentPassword` against the caller's hash. On a mismatch, answer **422** `ApiError.validationFailed({ currentPassword: '…' })`, **not 401**. The frontend's ky hook sends every 401 to the login page.
  - **Length:** require `newPassword` of at least 16, at least for SUPER_ADMIN. That matches `ResetPasswordDto` and `named-principals.md` §5.2.
  - **`email`:**
    - It writes `User.email`.
    - **`@EmailUnique()` can't be reused as-is.** It passes only when no user has the email, and the form always sends `email`, even unchanged. Check uniqueness ignoring the caller's own row.
  - **`name`:** it writes `AdminDetail.fullname` for ADMIN/SUPER_ADMIN, `AgentDetail.fullname` for AGENT, and `MerchantDetail.businessName` for MERCHANT, mirroring `user-profile.service.ts`.
  - **Session:** the JWT carries no email, so the session is unaffected by an email change.
- **Done when:**
  - a wrong current password is a 422 toast, not a logout;
  - a name-only save works;
  - SUPER_ADMIN can't set a password under 16.

### B12. Manual balance adjustment (D22, Step 12)

- **Why:** the only way to correct a balance. It is needed for the PENDING-payout case above, and for the earlier stranded reservations (`2427cc7`). `BalanceAdjustment` exists in the schema (Step 1), but nothing writes it.
- **Build:**
  - A POST that writes a `BalanceAdjustment` and its movement in one transaction, with a mandatory reason, `createdBy` from the CLS auth context, and SUPER_ADMIN/ADMIN only.
  - A GET for the adjustment history per holder.
  - Serialize `BalanceEntry.id` (a `BigInt`) as a string: `JSON.stringify` throws on it, and only at runtime.
- **Frontend:** no screen yet. It is waiting on this contract. Send the shapes when ready.

### B13. File upload and storage for merchant documents and top-up receipts

- **Why:** there is no upload route anywhere in `apps/dashboard` or `libs/` (no `FileInterceptor`, multer, MinIO or S3).
  - The Create Merchant form sends `ktpImage` and `siupFile` as the selected file's **name** (`src/pages/acc-management/manage-merchant/index.tsx:201–204`), and `registerMerchant` stores those strings.
  - The documents themselves are never kept.
  - The top-up `receiptImage` is a string with the same problem (B4).
- **Build:**
  - A `MinioModule` in `libs/`. Step 13 already plans one for exports.
  - An upload endpoint returning an object key, e.g. `POST files` with multipart, a size and type limit, and the uploader recorded.
  - Store keys in `MerchantDetail.ktpImage` / `siupFile` and `TopUpTransaction.receiptImage`.
  - A way for an admin to view a document, e.g. a short-lived presigned URL on the merchant-detail and top-up reads.
- **Frontend:** will switch from sending the name to uploading first and sending the key, once the endpoint exists.

### B14. Settlement: honour a method's own policy under a non-`FOLLOW_UPSTREAM` `'*'` policy (D34)

- **Why:** a `'*'` policy in `INSTANT`, `FIXED_DELAY` or `SCHEDULED` gets one run whose claim has no method filter. It settles payments on methods that have their own, later-releasing policy (build-order 10b). Example: a `'*'` INSTANT merchant with a QRIS delay is paid for QRIS within ten minutes.
- **Today:** latent; no merchant with that shape has purchases. The frontend warns on the settlement tab (`d35773d`).
- **Build:** either:
  - skip methods with their own in-force policy in a `'*'` run;
  - or fan every mode out per method, as `FOLLOW_UPSTREAM` already does.
- **Done when:** a method's own policy always wins. Then tell the frontend, so it can remove `detectOvertakeRisk()` and the banner.

### B15. Settlement: resolve a provider per run before a second QRIS provider goes live

- **Why:**
  - Runs carry a payment method but no provider. Two in-force windows on one method make it unsettleable under `FOLLOW_UPSTREAM`: `runsFor()` logs and skips it.
  - NOBU (`79ed2bf`) is a second QRIS provider. The day a merchant routes QRIS to NOBU while another merchant's QRIS goes through MotionPay, both providers' windows are in force on QRIS.
- **Build:** resolve each run's provider from the merchant's routing (`merchantFee.baseFee`), and pick that provider's window.
- **Done when:** two providers' windows on one method settle each merchant by its own provider.

### B16. Finish SBI and NOBU before they can be activated

- **Why:** both are in `ProviderNameEnum`, so `POST super-admin/provider` accepts them. The frontend will add both to its Activate list, marked "not integrated yet". Activating one and adding base fees would route merchants to a provider that can't carry the money.
- **SBI (`7bd58d8`):** the payout route exists. Still open, per `docs/upstream/sbi.md` §6 and §9:
  - `SBI_BASE_URL` (empty means every call is a transport failure, held PENDING for good);
  - a status checker;
  - a `uat-local` fake;
  - the signature, which hasn't been reproduced from a live capture;
  - `SBI_CALLBACK_ALLOWED_IPS`;
  - the `RC:31` reversal path.
- **NOBU (`79ed2bf`):** auth and signature only. `PurchaseQrisService.route()` handles MOTIONPAY only, so a merchant routed to NOBU fails with `No payin client for routed provider`.
- **Done when:** each provider passes its UAT flow. Then tell the frontend, so it can drop the "not integrated yet" caution.

---

## P2 — backlog, decisions and hygiene

### B17. Split `GET permissions` into management and "mine" (D8)

- `GET permissions` returns every permission row to every caller. The frontend uses the same URL both to build the signed-in user's ability (menu) and for "all permissions".
- Add `GET permissions/me`, scoped to the caller's role, and keep `GET permissions` admin-only for management. The frontend then points `getPermissionByAuthInfo()` at `/me`.
- The impact today is UI only: everyone gets the full menu client-side. The route roles in the frontend still hide pages.

### B18. Settlement run/batch history read endpoints

- `SettlementRun` / `SettlementBatch` exist and are written by `apps/settlement`, but `apps/dashboard` has no read for either.
- Suggested reads:
  - runs per merchant, with status, `dueAt`, `attempts`, `claimedBy`, batches and totals;
  - batches per run.
- Notes for the shapes:
  - don't compute durations from `claimedAt` / `finishedAt`; two clocks write them (10c);
  - batch ids have gaps (10f);
  - a batch holds at most 100 purchases since `f562a5a`;
  - `attempts > 1` means swept and reclaimed (10g, 10h).
- A "stuck runs" view: RUNNING with `attempts > 1`, and FAILED. It would have caught 10h, which the documented 15-minute and 3-day checks missed for days.

### B19. Excel export (Step 13) and statement comparison (Step 14)

- **Step 13:**
  - an export request row, processed in the background by `apps/settlement`;
  - filters for date, merchant, provider, method and status;
  - one row per transaction with the fee breakdown, amounts as text;
  - streamed with `exceljs` and uploaded to MinIO;
  - returns a presigned URL, with a daily cleanup.
- **Step 14:**
  - the upload endpoint, a `ReconciliationImport` row and the `UpstreamStatementParser` interface;
  - a matcher on `providerReference`;
  - no parsers until formats are known. Ask each upstream what reference their export carries first.
- Legacy also had `GET transactions/{purchase,topup,withdraw,disbursement}/csv` and per-transaction `:id/detail` routes. The frontend calls neither today (the Withdrawal CSV export is client-side). Build them only if asked.

### B20. Reconciliation (D5): the four calls the frontend makes

- **Frontend:** `GET reconciliation/recon`, `GET reconciliation/unrecon`, `GET reconciliation/calculate` and `POST reconciliation/file-upload/csv` (`src/api/reconciliation.api.ts`), on Transaction > Reconciliation. That page is visible to SUPER_ADMIN and ADMIN today, and every call is a 404.
- **Decision on record:** out of dashboard scope, for a dedicated app. Until it exists, agree with the frontend to hide the page.
- B19's comparison tool overlaps; decide whether the reconciliation app absorbs Step 14.
- Finding 9a is a QRIS create that timed out and stays PENDING for good. Its only recovery is the next-day file keyed on `external_id`.

### B21. Merchant-scoped read of its own settlement terms (D33 question 1)

- `GET merchant/:merchantId/settlement-policy` refuses MERCHANT, so the frontend hides the tab from merchants.
- If merchants should see their terms read-only, add a merchant-scoped read (the caller's own id only). The write stays admin-only.

### B22. Retire or remove a mistaken settlement-policy row (D33 question 2)

- A new `effectiveFrom` at or before a later stored schedule is refused with "retire it first", but no route retires a policy row. So a future-dated row entered by mistake can only have its terms corrected, never moved or removed, and it blocks every earlier change on that method until it takes effect.
- Add a retire (soft-delete) for a policy row that hasn't taken effect yet, or document the intended procedure.

### B23. Allow clearing a merchant's shareholders to none? (D31 question)

- An all-delete batch sums to 0 and is refused, so once a merchant has shareholders it can never go back to none. A merchant registered by an admin starts with none.
- Decide:
  - **If clearing is allowed:** allow an empty surviving set.
  - **If not:** keep refusing it. The frontend already disables deleting the last row.

### B24. Endpoint that lists `ProviderNameEnum`

- The frontend keeps a hand copy (`ACTIVATABLE_PROVIDER_NAMES`) for Activate New Provider. It drifted the first time the enum grew (SBI, NOBU).
- A `GET super-admin/provider-names` (or a `common/div` value), listing the enum with a "configured" flag, would end the copy. It could also carry an "integrated" flag for B16.

### B25. Refuse retiring a provider that still has in-force windows

- Retiring leaves a provider's settlement windows in force (`inForceWindowsByMethod` has no provider filter), and afterwards the window upsert refuses that provider, so they can't be closed.
- The frontend now tells admins to close windows first (`72b523f`).
- Refusing retire while in-force or upcoming windows exist, as `assertProvidersCanRetire()` already does for active base fees, would make that the backend's rule.

### B26. Restrict the `'*'` `FOLLOW_UPSTREAM` fan-out to purchase methods

- Today it fans out over every method with a window, including payout rails. `TRANSFERBANK`'s `BATCH_1` / `BATCH_2` pair then logs an error per merchant per tick, 144 a day each, with nothing to settle.

### B27. Should the policy POST refuse non-purchase methods?

- Settlement claims `PurchaseTransaction` only, so a policy on a payout rail is saved but never used. The frontend only offers purchase methods (`d35773d`), but the API accepts any.
- The base-fee POST already checks transaction types; the policy POST could too.

### B28. Notifications: build an endpoint, or agree the bell goes

- The header's notification bell (`src/layout/widgets/notification/notification-container.tsx`) calls `GET notifications` through the frontend's mock instance, for every user. With the mock off it reaches nothing.
- Decide:
  - **If notifications are a product feature:** define the endpoint, e.g. events for a merchant's failed payouts or approvals waiting.
  - **If not:** the frontend removes the widget.
- (The home charts' `home/pie` and `home/line` are also mock-only, but hidden behind `SHOW_CHARTS = false`.)

### B29. Business-day calendar (`businessDaysOnly`)

- Both the policy and window POSTs refuse `businessDaysOnly: true`, because `BusinessDayCalendar` is unbuilt and eligibility throws rather than guess a holiday. The frontend hard-codes `false`.
- Build it when a partner's holiday rules are known; then the frontend can offer the flag.

### B30. Small fixes and doc hygiene

- **Dev seed:**
  - **`MOTIONPAY` / `QRIS` / `TOPUP` in `DEV_BASE_FEES`** (`apps/config/prisma/seed/config-dev.seed.ts`). QRIS supports `PURCHASE` only, so the backend's own POST would refuse it. On a dev database, any edit to it from Base Fees fails.
  - **`DEV_PROVIDERS` now activates SBI and NOBU on every dev reseed**, because it is derived from the enum. Fine, if intended.
- **Settlement-policy DTO:** `settlement-policy.dto.ts:248` still derives `releases` as `"immediately on capture"` for `INSTANT`, which is a ten-minute slot.
- **`ProviderDto`'s comment** (`super-admin/dto/provider.dto.ts`) says `BaseFeeDto` omits `isActive` / `deletedAt`; it has carried both since `1f8fda1`.
- **Callback principals:** `PROVIDER_CALLBACK_USER_ID` maps both SBI and NOBU to `SYSTEM_05`. Give NOBU its own (e.g. `RESERVED_01`, id 6), so audit columns tell them apart.
- **Nobu token cache:** `NobuQrisAuthService.resolveToken()` caches Nobu's token under `providerName: ProviderNameEnum.SBI`.
- **`docs/upstream/sbi.md` §6** still lists "No SBI branch in `DisbursementService.route()`"; it exists since `7bd58d8`.
- **Leftover route:** remove `GET merchant/:merchantId/interval`. It returns only `{ userId }`, and nothing calls it.
- ~~**`dashboard-migration.md` D3:** its write-up still says `RolesGuard` is "deliberately not registered".~~ ✅ Done 2026-11-30, with B1–B3.
- **Drop MERCHANT from `BASE_FEE_READ_ROLES`** (`auth/auth.constant.ts`) once the frontend's merchant config page loads `fee/config` for admins only (`useProviders()` in `config-merchant-provider/index.tsx`). Until then a merchant can read every provider's base rates. It is kept only so that page doesn't 403.
- **D10:** decide how to baseline migrations. The dev DB has tables from `db push`, but no migration history.
- **`MotionPay` / `Jatelindo` credentials removed from `apps/transaction/.env.test`** in `7bd58d8` remain in git history. The commit says to treat them as exposed: rotate them.
- **Registrar 0% shareholder:** no new ones since B3, because `registerMerchant` no longer writes one. It still applies to merchants agents registered earlier, where the shareholder tab's even split gives those 0% rows a share. Decide whether the auto-split should skip 0% rows.

---

## Suggested order

1. ✅ **B1–B3 together — done 2026-11-30.** They touched every controller once, and the frontend needed no change. B3's decision: agents no longer register merchants.
2. **B4–B7, B13**, if top-ups and withdrawals are in the first release. B6's contract decision (D21) comes first, and B13 lets the top-up receipt and merchant documents be real.
3. **B11.** Small, and the frontend already has the forms.
4. **B8 and B9.** Decide which of the stubbed actions are kept; build those, and remove the rest with their buttons.
5. **B10, B12.** Needed as soon as real payouts run.
6. **B14–B16.** Before any merchant uses a `'*'` non-`FOLLOW_UPSTREAM` policy with purchases, before a second QRIS provider, and before SBI/NOBU activation.
7. **P2**, as product decisions land.

Each time a task lands, record it in `dashboard-migration.md` (§2 row status, and the D-number it closes), so the frontend's next comparison picks it up.

---

## Appendix A — every frontend call against the backend

Generated from `src/api/*.ts` (frontend) and `apps/dashboard/src/**/*.controller.ts` (backend) at the commits above. The `@Roles` column was regenerated from the code on 2026-11-30, after B1–B3. It names the role list the handler or its controller declares (a handler's own list wins); the lists' members are in B2's table and `auth/auth.constant.ts`. Before B1–B3, every route below except `super-admin/*`, the two registrations and settlement-policy was open to any logged-in user. Excluded: the frontend's own mock (`home/line`, `home/pie`, `notifications`, see B28) and the external region API (`emsifa.com/api-wilayah-indonesia`, called from the browser).

| # | Method | Path | Frontend caller | Backend handler | `@Roles` (2026-11-30) | Status |
|---|---|---|---|---|---|---|
| 1 | GET | `agent-detail` | `src/api/agent.api.ts:7` | `findAll` (`modules/agent-detail/agent-detail.controller.ts:28`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 2 | GET | `agent-detail/:id` | `src/api/agent.api.ts:11` | `findOne` (`modules/agent-detail/agent-detail.controller.ts:51`) | `AGENT_READ_ROLES` | ✅ Exists |
| 3 | GET | `agent-detail/dropdown` | `src/api/agent.api.ts:23` | `findAllNames` (`modules/agent-detail/agent-detail.controller.ts:43`) | `DASHBOARD_ROLES` | ✅ Exists |
| 4 | PATCH | `agent-detail/update/:id` | `src/api/agent.api.ts:45` | `update` (`modules/agent-detail/agent-detail.controller.ts:59`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 5 | GET | `agent/:id/merchants` | `src/api/agent.api.ts:17` | `findMerchantsByAgentId` (`modules/config-agent/config-agent.controller.ts:18`) | `AGENT_READ_ROLES` | ✅ Exists |
| 6 | POST | `auth-info` | `src/api/auth.api.ts:16` | `authInfo` (`auth/auth.controller.ts:36`) | none (exempt) | ✅ Exists |
| 7 | GET | `balance/agent/:id` | `src/api/balance.api.ts:15` | `agentBalance` (`modules/balance/balance.controller.ts:63`) | `AGENT_READ_ROLES` | ✅ Exists |
| 8 | GET | `balance/aggregate/agent` | `src/api/balance.api.ts:11` | `aggregateAgent` (`modules/balance/balance.controller.ts:45`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 9 | GET | `balance/aggregate/internal` | `src/api/balance.api.ts:7` | `aggregateInternal` (`modules/balance/balance.controller.ts:29`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 10 | GET | `balance/aggregate/merchant` | `src/api/balance.api.ts:19` | `aggregateMerchant` (`modules/balance/balance.controller.ts:37`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 11 | GET | `balance/merchant/:id` | `src/api/balance.api.ts:23` | `merchantBalance` (`modules/balance/balance.controller.ts:53`) | `DASHBOARD_ROLES` | ✅ Exists |
| 12 | GET | `common/div` | `src/api/config-common.api.ts:6` | `findManyByDiv` (`modules/config-common/config-common.controller.ts:19`) | `DASHBOARD_ROLES` | ✅ Exists |
| 13 | GET | `fee/config` | `src/api/provider.api.ts:6` | `findAllConfig` (`modules/config-fee/config-fee.controller.ts:18`) | `BASE_FEE_READ_ROLES` | ✅ Exists |
| 14 | POST | `login` | `src/api/auth.api.ts:7` | `login` (`auth/auth.controller.ts:26`) | public (`@PublicApi()`) | ✅ Exists |
| 15 | GET | `merchant-detail` | `src/api/merchant.api.ts:14` | `findAll` (`modules/merchant-detail/merchant-detail.controller.ts:34`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 16 | GET | `merchant-detail/:id` | `src/api/merchant.api.ts:22` | `findOne` (`modules/merchant-detail/merchant-detail.controller.ts:54`) | `DASHBOARD_ROLES` | ✅ Exists |
| 17 | GET | `merchant-detail/dropdown` | `src/api/merchant.api.ts:28` | `findAllNames` (`modules/merchant-detail/merchant-detail.controller.ts:46`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 18 | PATCH | `merchant-detail/update/:id` | `src/api/merchant.api.ts:62` | `update` (`modules/merchant-detail/merchant-detail.controller.ts:62`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 19 | PUT | `merchant-signature/allowed-ips` | `src/api/merchant-signature.api.ts:28` | `updateAllowedIps` (`modules/merchant-signature/merchant-signature.controller.ts:68`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 20 | GET | `merchant-signature/generate-secret-key` | `src/api/merchant-signature.api.ts:7` | `generateSharedSecretKey` (`modules/merchant-signature/merchant-signature.controller.ts:29`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 21 | POST | `merchant-signature/register-webhook-url` | `src/api/merchant-signature.api.ts:13` | `registerWebhookUrl` (`modules/merchant-signature/merchant-signature.controller.ts:41`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 22 | GET | `merchant-signature/status` | `src/api/merchant-signature.api.ts:21` | `status` (`modules/merchant-signature/merchant-signature.controller.ts:87`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 23 | POST | `merchant/:id/agent-shareholder` | `src/api/config-merchant.api.ts:27` | `upsertAgentShareholder` (`modules/config-merchant/config-merchant.controller.ts:74`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 24 | GET | `merchant/:id/config` | `src/api/config-merchant.api.ts:6` | `findAllConfigByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:51`) | `DASHBOARD_ROLES` | ✅ Exists |
| 25 | POST | `merchant/:id/provider` | `src/api/config-merchant.api.ts:17` | `upsertProvider` (`modules/config-merchant/config-merchant.controller.ts:61`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 26 | GET | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:7` | `findAllSettlementPolicyByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:109`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 27 | POST | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:20` | `upsertSettlementPolicy` (`modules/config-merchant/config-merchant.controller.ts:87`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 28 | GET | `permissions` | `src/api/auth.api.ts:11` | `findAll` (`modules/permission/permission.controller.ts:24`) | `DASHBOARD_ROLES` | ✅ Exists (B17) |
| 29 | GET | `permissions/:id` | `src/api/permission.api.ts:12` | `findOne` (`modules/permission/permission.controller.ts:32`) | `DASHBOARD_ROLES` | ✅ Exists |
| 30 | GET | `reconciliation/calculate` | `src/api/reconciliation.api.ts:42` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 31 | POST | `reconciliation/file-upload/csv` | `src/api/reconciliation.api.ts:53` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 32 | GET | `reconciliation/recon` | `src/api/reconciliation.api.ts:14` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 33 | GET | `reconciliation/unrecon` | `src/api/reconciliation.api.ts:28` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 34 | POST | `settlement/settle` | `src/api/settlement.api.ts:36` | `settle` (`modules/settlement/settlement.controller.ts:51`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B8) |
| 35 | GET | `settlement/settled` | `src/api/settlement.api.ts:30` | `findAllSettled` (`modules/settlement/settlement.controller.ts:24`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 36 | GET | `settlement/unsettled` | `src/api/settlement.api.ts:13` | `findAllUnsettled` (`modules/settlement/settlement.controller.ts:35`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 37 | GET | `super-admin/base-fee` | `src/api/super-admin.api.ts:42` | `findAllBaseFee` (`super-admin/super-admin.controller.ts:59`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 38 | POST | `super-admin/base-fee` | `src/api/super-admin.api.ts:47` | `upsertBaseFee` (`super-admin/super-admin.controller.ts:48`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 39 | GET | `super-admin/provider` | `src/api/super-admin.api.ts:27` | `findAllProvider` (`super-admin/super-admin.controller.ts:110`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 40 | POST | `super-admin/provider` | `src/api/super-admin.api.ts:32` | `upsertProvider` (`super-admin/super-admin.controller.ts:71`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 41 | POST | `super-admin/provider/retire` | `src/api/super-admin.api.ts:37` | `retireProvider` (`super-admin/super-admin.controller.ts:90`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 42 | POST | `super-admin/register-admin` | `src/api/super-admin.api.ts:22` | `registerAdmin` (`super-admin/super-admin.controller.ts:32`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 43 | POST | `super-admin/reset-password` | `src/api/super-admin.api.ts:17` | `resetPassword` (`super-admin/super-admin.controller.ts:40`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 44 | GET | `super-admin/settlement-window` | `src/api/super-admin.api.ts:52` | `findAllSettlementWindow` (`super-admin/super-admin.controller.ts:141`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 45 | POST | `super-admin/settlement-window` | `src/api/super-admin.api.ts:57` | `upsertSettlementWindow` (`super-admin/super-admin.controller.ts:123`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 46 | GET | `transactions/disbursement` | `src/api/transaction-disbursement.api.ts:14` | `findAll` (`modules/disbursement/disbursement.controller.ts:24`) | `DASHBOARD_ROLES` | ✅ Exists |
| 47 | POST | `transactions/disbursement/notify-merchant` | `src/api/transaction-disbursement.api.ts:32` | `notifyMerchant` (`modules/disbursement/disbursement.controller.ts:70`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9) |
| 48 | POST | `transactions/disbursement/refresh-status` | `src/api/transaction-disbursement.api.ts:26` | `refreshStatus` (`modules/disbursement/disbursement.controller.ts:56`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9, B10) |
| 49 | POST | `transactions/disbursement/resend-callback` | `src/api/transaction-disbursement.api.ts:20` | `resendCallback` (`modules/disbursement/disbursement.controller.ts:42`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9) |
| 50 | GET | `transactions/purchase` | `src/api/transaction-purchase.api.ts:14` | `findAll` (`modules/purchase/purchase.controller.ts:24`) | `DASHBOARD_ROLES` | ✅ Exists |
| 51 | POST | `transactions/purchase/notify-merchant` | `src/api/transaction-purchase.api.ts:32` | `notifyMerchant` (`modules/purchase/purchase.controller.ts:68`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9) |
| 52 | POST | `transactions/purchase/refresh-status` | `src/api/transaction-purchase.api.ts:26` | `refreshStatus` (`modules/purchase/purchase.controller.ts:54`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9) |
| 53 | POST | `transactions/purchase/resend-callback` | `src/api/transaction-purchase.api.ts:20` | `resendCallback` (`modules/purchase/purchase.controller.ts:40`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B9) |
| 54 | GET | `transactions/topup` | `src/api/transaction-top-up.api.ts:32` | `findAll` (`modules/topup/topup.controller.ts:21`) | `DASHBOARD_ROLES` | ✅ Exists |
| 55 | POST | `transactions/topup` | `src/api/transaction-top-up.api.ts:6` | — | — | ❌ Missing (B4) |
| 56 | POST | `transactions/topup/approve` | `src/api/transaction-top-up.api.ts:12` | — | — | ❌ Missing (B5) |
| 57 | POST | `transactions/topup/reject` | `src/api/transaction-top-up.api.ts:18` | — | — | ❌ Missing (B5) |
| 58 | GET | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:32` | `findAll` (`modules/withdraw/withdraw.controller.ts:24`) | `DASHBOARD_ROLES` | ✅ Exists |
| 59 | POST | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:6` | — | — | ❌ Missing (B6) |
| 60 | POST | `transactions/withdraw/approve` | `src/api/transaction-withdrawal.api.ts:12` | `approve` (`modules/withdraw/withdraw.controller.ts:42`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B7) |
| 61 | POST | `transactions/withdraw/reject` | `src/api/transaction-withdrawal.api.ts:18` | `reject` (`modules/withdraw/withdraw.controller.ts:55`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 Stub (B7) |
| 62 | POST | `user/admin/register-agent` | `src/api/agent.api.ts:29` | `registerAgent` (`modules/user/user.controller.ts:55`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 63 | POST | `user/admin/register-merchant` | `src/api/merchant.api.ts:34` | `registerMerchant` (`modules/user/user.controller.ts:41`) | `MERCHANT_REGISTRAR_ROLES` | ✅ Exists (B3) |
| 64 | POST | `user/change-password` | `src/api/user.api.ts:11` | — | — | ❌ Missing (B11) |
| 65 | GET | `user/profile` | `src/api/user.api.ts:6` | `profile` (`modules/user/user.controller.ts:33`) | `DASHBOARD_ROLES` | ✅ Exists |
| 66 | PATCH | `user/profile` | `src/api/user.api.ts:15` | — | — | ❌ Missing (B11) |

**Backend route nothing calls:** `GET merchant/:merchantId/interval` (`modules/config-merchant/config-merchant.controller.ts:41`), see B30. `GET app` and `GET health` are infrastructure.

Backend handler paths are relative to `apps/dashboard/src/`.
