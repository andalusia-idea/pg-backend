# Backend Tasks for a Complete Dashboard Integration

**As of:** 2026-12-06 · **Backend:** `pg-backend` `d41fb0a` (`dev`, pushed; `main` last took `dev` on 2026-10-28) · **Frontend:** `PG-Dashboard` `f31f0d4`, compared in full on 2026-12-06

**Progress:**
- **Done 2026-11-30:** B1–B7, checked against frontend `9d15eaf`. B7 is done for `MANUAL` approval; `API` approval became a task of its own, B31.
- **Done 2026-12-01:** B11, change password and edit profile. Checked against the frontend's My Profile form and mock at `c570928`. Committed in `9426851`, with its docs in `687855f`.
- **Done 2026-12-01:** B8 and B9, the stubbed admin actions:
  - Settle and both resend-callbacks are removed *(a mistake, corrected on 2026-12-03: both are restored and built, see below)*;
  - notify-merchant is built for purchases and disbursements;
  - refresh-status answers 422 until B10 builds it.

  Checked against the frontend's buttons at `c570928`. Committed in `d6a5f2a`, with its docs in `e6203b0`.
- **Reordered 2026-12-02:** the [Suggested order](#suggested-order) now starts with the tasks that need no decision from the backend dev. Everything else is in [Open decisions](#open-decisions), each with the question it waits on.
- **Done 2026-12-02:** B12, manual balance adjustment: `POST` and `GET balance/adjustment`, SUPER_ADMIN and ADMIN only. Run against a real Postgres (PGlite, every migration), 21 of 21 checks. Committed in `63fd40f`, with its docs in `89e8987`.
- **Done 2026-12-02:** B10's manual half, items 2 and 3: `POST transactions/disbursement/resolve` and `GET transactions/disbursement/stuck`, SUPER_ADMIN and ADMIN only. Run against a real Postgres (PGlite, every migration), together with `apps/transaction`'s real payout callback, 20 of 20 checks. B10 stays open for item 1 and refresh-status. Committed in `40816da`, with its docs in `0c21bc4`.
- **Done 2026-12-03:** item 7 of the Suggested order, the small routes and guards:
  - **B26:** a `'*'` `FOLLOW_UPSTREAM` policy fans out over purchase methods only;
  - **B25:** retiring a provider is refused while it has a settlement window in force or upcoming;
  - **B24:** `GET super-admin/provider-names`;
  - **B17:** `GET permissions/me`.

  Run against a real Postgres (PGlite, every migration), 20 of 20 checks. Committed in `4606770`, with its docs in `8499c22`.
- **Done 2026-12-03:** item 8 of the Suggested order, B30's items with no decision in them, and two notes from B9:
  - the fee cache dropped after the commit, deletes included;
  - Nobu's token read under `NOBU`;
  - the dev seed's `QRIS` / `TOPUP` base fee removed;
  - the `INSTANT` wording, `ProviderDto`'s comment and `docs/upstream/sbi.md` corrected;
  - `GET merchant/:merchantId/interval` removed;
  - the callback comments brought up to date, and `askRetry` removed.

  Run against a real Postgres (PGlite, every migration), 9 of 9 checks. B30 stays open for its items that need a decision. Committed in `c6af9cf`, with its docs in `95e05bf`.
- **Done 2026-12-03:** B18, settlement run and batch history: `GET settlement/runs`, `GET settlement/runs/stuck` and `GET settlement/runs/:runId/batches`, SUPER_ADMIN and ADMIN only, and an optional `batchId` on `GET settlement/settled`. Run against a real Postgres (PGlite, every migration), with `apps/settlement`'s real runner, sweeper and settlement writing the rows, 15 of 15 checks. The shapes are a proposal until the frontend builds a screen. Committed in `057e921`, with its docs in `7adfb03`.
- **Built 2026-12-03, held for review:** B14, item 10 of the Suggested order. A `'*'` run now skips the methods its merchant has a policy of their own for, so a method's own policy always wins (D34). It changes what the settlement engine claims, so the backend dev reviews it before it reaches `main`. It is committed on `dev` as `636a870`, with its docs in `fdea571`, both pushed; it is not in `main` yet. Run against a real Postgres (PGlite, every migration) with the real runner and engine, 9 of 9 checks, including the engine as it was paying QRIS two days early on the same data.
- **Committed and pushed:** B1–B3 in `9201475`, B4–B7 in `ca09b82`.
- **Re-checked after the push (2026-11-30), backend `19af703` against frontend `9d15eaf`:**
  - every frontend call was matched again, with the same result as the Summary below;
  - the frontend hasn't switched to B4–B7 yet. Its open items are in `PG-Dashboard`'s `new-task.md`: To do #1–#5 for top-ups and withdrawals, and To do #6 for B9's buttons;
  - B9 and B11 have new frontend notes below.
- **Verified live, 2026-11-30:** B4–B7 ran against a real database (a throwaway copy built from every migration and the dev seeds). 61 of 61 checks passed, including two approvals at the same instant, and 30 existing routes still answer. The full list is in `dashboard-migration.md`'s 2026-11-30 (second change) block.
- **Deferred:** B13, file upload, as decided on 2026-11-30.
- **Compared 2026-12-03, after the push:** backend `fdea571` against frontend `c570928`. The full write-up is `dashboard-migration.md`'s 2026-12-03 post-push comparison block, and `PG-Dashboard`'s `new-task.md` was rewritten from it.
  - **The frontend's three commits after `9d15eaf` are right:** the D21 withdrawal body (`59fbea8`), the top-up `nominal` as a string (`27435c2`), and PENDING-only top-up buttons (`c570928`).
  - **Every frontend call matched again,** with the same result as the Summary below.
  - **The frontend hasn't picked up anything built since B4–B7.** Its tracker lists what each change asks of it:
    - To do #1 for B8–B9's buttons;
    - To do #3 for B11's 16-character minimum;
    - To do #4 and #5 for B24 and B17;
    - new screens N1–N3 for B12, B10 and B18.
  - **D35 is settled:** its last two frontend items were fixed before 2026-11-30 and checked now.
  - **B14 is on `dev`, not on the `b14-review` branch the earlier docs named.** It reaches `main` with the next `dev` → `main` merge, which also carries B1–B18, so it is reviewed before that merge.
- **Done 2026-12-03, correcting 2026-12-01:** B8 and B9's removed actions are restored and built, since the frontend wants them:
  - **Settle** (`POST settlement/settle`): "settle the selected rows' merchants now, under their policies". It queues a settlement run, due now, for each merchant and payment method with a selected row due under its policy, and answers each row with its outcome. `apps/settlement` settles the run within about 2 minutes.
  - **Resend Callback** (`POST transactions/purchase/resend-callback` and `…/disbursement/resend-callback`): re-applies the provider's last logged callback to a PENDING purchase or payout, exactly as the live callback would, for MotionPay QRIS, Transfer and Biller, Jatelindo and SBI.
  - **Shared so the replay is the live path:** `calculatePurchaseFee` and `purchaseFeeDetailRows` in `libs/microservice`, `buildPayinCaptured` in `libs/balance`, and the five providers' callback mappers as pure functions in `apps/transaction`.

  Run against a real Postgres (PGlite, every migration), with `apps/settlement`'s real runner, `apps/config`'s real fee service and `apps/transaction`'s real webhook services and translators, 32 of 32 checks. The full write-up is `dashboard-migration.md`'s 2026-12-03 (fifth change) block.
- **Added 2026-12-06:** B32, harden login and sessions (P0), from the frontend's security check of the login path. Injection is sound; throttling, token revocation, timing, query-string credentials and Swagger are not. See B32 and D37.
- **Compared 2026-12-06, in full:** backend `d41fb0a` against frontend `f31f0d4`, the frontend's 21 commits since `c570928` included. The write-up is `dashboard-migration.md`'s 2026-12-06 comparison block, and `PG-Dashboard`'s `new-task.md` was rewritten from it.
  - **No contract drift.** Every route was re-extracted from the controllers with its `@Roles()` list (71 callable routes, plus `app` and `health`), and every call from `src/api/*.api.ts` (79: 75 to us, 4 to the external region API). The 75 match as the Summary below says.
  - **Every route we serve now has a caller, for the first time.** "Backend route nothing calls" is 0, down from 9. The frontend built B12's, B10's and B18's screens on 2026-12-06, and switched to B24's and B17's routes on 2026-12-04.
  - **B12's, B10's and B18's shapes are no longer proposals.** The frontend checked `balance-adjustment.dto.ts`, `resolve-disbursement.dto.ts` and `settlement-run.dto.ts` field by field against its own types: all three match exactly, `olderThanHours`'s 1-to-8760 range and `entryId`-as-string included. Treat them as settled contracts now.
  - **Six frontend notes in this file are discharged:** B7's "disable Approve via API on every row" (hidden 2026-12-04), B11's 16-character minimum (2026-12-04), B13's `String(values.receiptImage)` (dropped 2026-12-01), B17's item 1 (2026-12-04), B24's "drop the two hand-kept lists" (2026-12-04), and B32's security headers (2026-12-06). Each one's block says so below.
  - **B17's item 2 and B32's part 6 are now unblocked:** nothing calls `GET permissions` or `/:id`, so both can turn admin-only today.
  - **One frontend note is still open:** B30's `BASE_FEE_READ_ROLES` waits on the merchant config page loading `fee/config` for admins only, which is the frontend's T5 (Open decisions question 26).
  - **The frontend's own new work,** for reference: an AI workflow with Playwright browser tests, a fresh-eyes reviewer and commit guards (`f31f0d4`), and the 2026-12-04/05/06 bug fixes its tracker lists. None of it asks anything of us.
- **Remaining:** 15 of the 32 tasks are open, B14 among them until it is reviewed and merged.

Each finished task has a ✅ block under its heading with what was built and where it differs from the plan.

Everything `apps/dashboard` (and, where it reaches the dashboard, `apps/settlement`/`apps/transaction`) still has to do for the frontend to work end to end against the real backend.

**How this list was built:**
- every HTTP call in the frontend's `src/api/*.ts` (75 to the backend, plus 13 to the frontend's own mock and 4 to an external region API) was matched against every route in `apps/dashboard/src/**/*.controller.ts`;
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
| Frontend calls to the backend | 75 | The whole surface, from `src/api/*.ts` |
| ✅ Route exists and works | 69 | Shape checked in earlier passes (`dashboard-migration.md` §2); 6 of them since 2026-11-30 (B4–B7), 4 since 2026-12-01 (B11, and B9's two notify-merchants), and 3 since 2026-12-03 (B8's settle and B9's two resend-callbacks). The 9 that had no caller gained one on 2026-12-04 and 2026-12-06 |
| 🟡 Route exists but is not built | 2 | `refresh-status` on purchases and disbursements: 422 `NOT_IMPLEMENTED` until B10 |
| ❌ No route at all | 4 | 404 today, all reconciliation, out of dashboard scope per D5. B8's settle and B9's two resend-callbacks were removed on 2026-12-01 and restored, built, on 2026-12-03 |
| Backend route nothing calls | 0 | Was 9. The frontend built B12's, B10's and B18's screens on 2026-12-06 and switched to B24's and B17's routes on 2026-12-04, so every dashboard route we serve is called. The leftover `GET merchant/:merchantId/interval` was removed in B30 |

**Done 2026-11-30, the three P0s:**
- **B1:** every read is limited to the caller. A MERCHANT sees itself, an AGENT itself and its merchants; anyone else's id is a 403.
- **B2:** every route has a role list, and a spec fails if a new route doesn't.
- **B3:** only SUPER_ADMIN and ADMIN register merchants.

**Done 2026-11-30, the money flows (B4–B7):**
- **Top-ups:** a merchant creates one, and an admin approves it, which credits the balance, or rejects it.
- **Withdrawals:** a merchant or an agent creates one, which reserves the amount plus fees. An admin approves it by hand, which pays it out of the reservation, or rejects it, which returns the reservation.
- **D21's contract** is settled. The frontend has to switch its withdrawal body to it.
- **Left out:** approval by `API` (B31), and file upload (B13, deferred).

**Done 2026-12-01, self-service (B11):** any signed-in user changes their own name and email, and their own password given the current one. SUPER_ADMIN and ADMIN need at least 16 characters.

**Done 2026-12-01, the stubbed admin actions (B8, B9):** no route answers success while doing nothing any more.
- **Notify merchant** re-sends the notification a purchase or payout settled with, and says whether the merchant's endpoint took it.
- **Settle** and **Resend Callback** were removed. That was a mistake, corrected on 2026-12-03, below.
- **Refresh Status** answers 422 until B10 builds the provider status inquiry it needs.

**Done 2026-12-02, manual balance adjustment (B12):** an admin corrects any holder's balance, bucket by bucket, with a mandatory reason, and reads the history. No bucket goes below zero, and a reservation a PENDING payout or withdrawal still holds can't be released this way.

**Done 2026-12-02, stuck payouts (B10, items 2 and 3):** an admin resolves a PENDING payout as SUCCESS or FAILED, with a mandatory reason, and it moves the same money a provider callback would. A list shows payouts PENDING longer than N hours. A late callback can no longer settle a payout a second time.

**Done 2026-12-03, small routes and guards (B26, B25, B24, B17):**
- Settlement no longer fans a wildcard policy out onto payout rails, which ends an error logged 144 times a day per merchant.
- Retiring a provider is refused while it has a settlement window in force or upcoming.
- `GET super-admin/provider-names` serves the provider enum, so the frontend needs no copy of it.
- `GET permissions/me` serves the caller's own permissions, for the menu.

**Done 2026-12-03, B30's small fixes (item 8):** a merchant fee or shareholder change now reaches `apps/config`'s fee calculation at once instead of up to 6 hours later, Nobu's token is shared under one key, and the dev seed, comments and docs say what the code does.

**Done 2026-12-03, settlement run and batch history (B18):** an admin can see every settlement run, its batches and their purchases, and a stuck view flags the runs that need a person. It catches the retry cycle of finding 10h, which the documented checks missed for days.

**Built 2026-12-03, held for review (B14):** a merchant's default `'*'` policy no longer settles a method that has its own policy, so a QRIS delay can't be overtaken by an `INSTANT` default. It is on `dev` (`636a870`) and waits for the backend dev's review before `dev` is merged to `main`.

**Done 2026-12-03, Settle and Resend Callback (B8, B9, restored and built):**
- **Settle** settles the selected rows' merchants now, under their own policies. It queues a run for each merchant and method with a row that is due, and says for every row whether it will settle, when its policy releases it, or why settlement can't take it. The policy still decides: nothing is settled early.
- **Resend Callback** re-applies a provider's final callback that was logged but never applied, to a purchase or payout still PENDING, moving the same money as the live callback. It can't land twice, against a late live callback or a second click.

The biggest gaps left, in order:

1. **A stuck payout can be resolved by hand, but not checked with its provider (B10 item 1, P1).** The admin asks the provider outside the system, then resolves. Refresh Status, for purchases and payouts, still answers 422: it waits on how the dashboard reaches the provider calls (Open decisions, question 1).
2. **Withdrawals are approved by hand only (B31, P2).** "Approve via API" answers 422 until a provider payout exists for withdrawals.

File upload (B13) is no longer a gap for now: it is deferred to a future release, and `receiptImage` stays a free string.

### All tasks at a glance

| # | Task | Priority | Area | Status |
|---|---|---|---|---|
| B1 | Scope every read and write to the caller | P0 | Authorization | ✅ Done 2026-11-30 |
| B2 | Put `@Roles()` on every dashboard route | P0 | Authorization | ✅ Done 2026-11-30 |
| B3 | Fix `MERCHANT_REGISTRAR_ROLES` (ADMIN in, AGENT decision) | P0 | Authorization | ✅ Done 2026-11-30 |
| B4 | `POST transactions/topup` (create) | P1 | Missing route | ✅ Done 2026-11-30 |
| B5 | `POST transactions/topup/approve` and `/reject` | P1 | Missing route | ✅ Done 2026-11-30 |
| B6 | `POST transactions/withdraw` (create), and settle D21's contract | P1 | Missing route | ✅ Done 2026-11-30 |
| B7 | `POST transactions/withdraw/approve` and `/reject` (stubs) | P1 | Stub | ✅ Done 2026-11-30 (`MANUAL`; `API` is B31) |
| B8 | `POST settlement/settle` (stub): decide, then remove or wire to the engine | P1 | Stub | ✅ Done 2026-12-03 (wired to the engine: queues runs under each merchant's policy; removed by mistake on 2026-12-01) |
| B9 | Purchase/disbursement resend-callback, refresh-status, notify-merchant (stubs) | P1 | Stub | ✅ Done 2026-12-03 (notify-merchant built 2026-12-01; resend-callback, removed by mistake on 2026-12-01, built 2026-12-03; refresh-status moves to B10) |
| B10 | Resolve payouts that stay PENDING (status inquiry or manual resolve), and B9's refresh-status | P1 | Missing feature | Partly done 2026-12-02: manual resolve and stuck list built; the status inquiry and refresh-status wait for a decision |
| B11 | `POST user/change-password` and `PATCH user/profile` (D36) | P1 | Missing route | ✅ Done 2026-12-01 |
| B12 | Manual balance adjustment (D22, Step 12) | P1 | Missing feature | ✅ Done 2026-12-02 |
| B13 | File upload and storage for merchant documents and top-up receipts | P1 | Missing feature | ⏸ Deferred (future release) |
| B14 | Settlement: honour a method's own policy under a non-`FOLLOW_UPSTREAM` `'*'` (D34) | P1 | Settlement correctness | Built 2026-12-03, on `dev` (`636a870`), held for review before `main` |
| B15 | Settlement: resolve a provider per run before a second QRIS provider goes live | P1 | Settlement correctness | Open |
| B16 | Finish SBI and NOBU before they can be activated | P1 | New providers | Open |
| B17 | Split `GET permissions` into management and "mine" (D8) | P2 | Contract | ✅ Done 2026-12-03 (`/me` built; `GET permissions` turns admin-only after the frontend switches) |
| B18 | Settlement run/batch history read endpoints | P2 | Missing feature | ✅ Done 2026-12-03 (shapes proposed; no frontend screen yet) |
| B19 | Excel export (Step 13) and statement comparison (Step 14) | P2 | Missing feature | Open |
| B20 | Reconciliation app (D5): the four calls the frontend makes | P2 | Out of dashboard scope | Open |
| B21 | Merchant-scoped read of its own settlement terms (D33 question 1) | P2 | Decision + route | Open |
| B22 | Retire or remove a mistaken settlement-policy row (D33 question 2) | P2 | Decision + route | Open |
| B23 | Allow clearing a merchant's shareholders to none? (D31 question) | P2 | Decision | Open |
| B24 | Endpoint that lists `ProviderNameEnum` | P2 | Contract | ✅ Done 2026-12-03 |
| B25 | Refuse retiring a provider that still has in-force windows | P2 | Guard | ✅ Done 2026-12-03 |
| B26 | Restrict the `'*'` `FOLLOW_UPSTREAM` fan-out to purchase methods | P2 | Settlement noise | ✅ Done 2026-12-03 |
| B27 | Should the policy POST refuse non-purchase methods? | P2 | Decision | Open |
| B28 | Notifications: build an endpoint, or agree the bell goes | P2 | Decision | Open |
| B29 | Business-day calendar (`businessDaysOnly`) | P2 | Missing feature | Open |
| B30 | Small fixes and doc hygiene | P2 | Hygiene | Partly done 2026-12-03: the items with no decision in them; the rest wait on Open decisions |
| B31 | Withdrawal approval by `API`: a provider payout and its callback | P2 | Missing feature | Open |
| B32 | Harden login and sessions: throttle, revocable tokens, constant-time misses, body-only credentials, Swagger | P0 | Security | Open (added 2026-12-06) |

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
>   - The create routes (`POST transactions/topup`, `/withdraw`) came later, with B4 and B6 (2026-11-30). Both take the holder from the token, as the table says, and ignore the body's `userId`.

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
> - **What was built:** every route in `apps/dashboard` carries a `@Roles()` list, on the handler or its controller. The lists are nine purpose-named constants in `auth/auth.constant.ts`, plus `MERCHANT_REGISTRAR_ROLES` (B3). B4 and B6 added `TOPUP_REQUESTER_ROLES` and `WITHDRAW_REQUESTER_ROLES`.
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
| `merchant-detail/update/:userId` (`merchant/:merchantId/interval` removed in B30) | SUPER_ADMIN, ADMIN (`MERCHANT_ADMIN_ROLES`) |
| `merchant-signature/*` | MERCHANT (`MERCHANT_INTEGRATION_ROLES`) |
| `merchant/:merchantId/config` | all four, scoped, read (`DASHBOARD_ROLES`) **(changed:** an AGENT's merchant detail page loads it too) |
| `merchant/:merchantId/provider`, `/agent-shareholder`, `/settlement-policy` | SUPER_ADMIN, ADMIN (`MERCHANT_TERMS_ROLES`) |
| `fee/config` | SUPER_ADMIN, ADMIN, MERCHANT (`BASE_FEE_READ_ROLES`) **(changed, temporary:** the merchant config page loads it for every role; see B30) |
| `balance/aggregate/internal`, `/merchant`, `/agent` | SUPER_ADMIN, ADMIN (`BALANCE_AGGREGATE_ROLES`) |
| `balance/adjustment`, POST and GET (B12) | SUPER_ADMIN, ADMIN (`BALANCE_ADJUSTMENT_ROLES`, named apart so widening the readers of totals never widens who may change them) |
| `transactions/*` list routes | all four, scoped (`DASHBOARD_ROLES`) |
| `transactions/*/refresh-status`, `/notify-merchant`, `/resend-callback` (B9), `transactions/disbursement/resolve` and `/stuck` (B10), `transactions/topup/approve`, `/reject`, `transactions/withdraw/approve`, `/reject`, `settlement/*`, including `settle` (B8) and `runs`, `runs/stuck` and `runs/:runId/batches` (B18) | SUPER_ADMIN, ADMIN (`TRANSACTION_OPERATOR_ROLES`). Top-up approve and reject since B5. `resend-callback` and `settle` were removed on 2026-12-01 and restored on 2026-12-03 |
| `transactions/topup` (create, B4) | MERCHANT (`TOPUP_REQUESTER_ROLES`), holder from the token. Decided with B4: no agent top-ups, and no admin creating one on a merchant's behalf |
| `transactions/withdraw` (create, B6) | MERCHANT, AGENT (`WITHDRAW_REQUESTER_ROLES`), holder from the token. No admin creating one on someone's behalf |
| `common/div`, `permissions`, `permissions/:id`, `permissions/me` (B17), `user/profile` (GET, and PATCH since B11), `user/change-password` (B11) | all four (`DASHBOARD_ROLES`; keeps machine principals out). See B17 for `permissions` |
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

### B32. Harden login and sessions

**Added 2026-12-06,** from the frontend's security check of the login path (`PG-Dashboard` `new-task.md`, What changed; `dashboard-migration.md` D37).

**Already sound, nothing to do:**
- **No SQL injection:** `validateUser` reads the user with Prisma, which binds values as parameters. The only raw SQL is Terminus's fixed `SELECT 1`.
- **No query-operator injection:** `passport-local`'s `lookup` returns `null` for an object or array, so `{"email": {"contains": "a"}}` is a 400 "Missing credentials" before Prisma sees it.
- **Passwords:** argon2 hashes and verifies; any character and any length up to the 100 KB body limit is safe.
- **Answers:** a wrong email and a wrong password get the same "Invalid email or password"; unknown errors answer a generic 500; the provisioning password is compared with `secretEquals`; request bodies are never logged, and production redacts `authorization`.

**Build, in order of risk:**
1. **Throttle login per account and per IP.**
   - **Today:** the only limit is the ingress's `limit-rps: 20` per IP (`throttler.md` §2). One IP can try about 72,000 passwords an hour, a botnet far more, and there is no per-account limit or lockout.
   - **It also costs CPU:** every attempt on a real email runs argon2, so a login flood slows the whole app.
   - **Build:** `@nestjs/throttler` on `POST login`, as `throttler.md` §3 recommends for `apps/dashboard`: a small budget per email (e.g. 5 a minute) and a larger one per IP, kept in Redis so every pod shares it, answering 429 with `Retry-After`. The email key must not reveal whether the account exists.
2. **Make tokens revocable.**
   - **Today:** a token lives 12 hours (`JWT_ACCESS_TOKEN_EXPIRE`), and `JwtStrategy.validate` returns the payload without reading the user. A soft-deleted account, a password changed by its owner or reset by Super Admin, and a logout all leave the token working until it expires. `user-profile.service.ts` already notes "the JWT carries no password version to revoke them by".
   - **Decide** (Open decisions question 11): a `tokenVersion` (or `passwordChangedAt`) on `User`, signed into the token and compared on each request, bumped on password change, reset and delete; or a Redis deny-list keyed by the token's `jti`. The first also gives a "sign out everywhere".
   - **Then:** a `POST logout` that revokes, for the frontend to call.
3. **Answer an unknown email in the same time as a wrong password.**
   - **Today:** `validateUser` returns `null` at once when no user matches, and runs argon2 (tens of milliseconds) when one does. Timing tells which emails have accounts.
   - **Build:** verify the password against a fixed dummy argon2 hash when the user is missing, and discard the result.
4. **Read credentials from the body only.** `passport-local` falls back to `req.query` (`lookup(req.query, ...)`), and `pino-http` logs `req.url`, so a password sent in the query string lands in the logs. Wrap `LocalStrategy` to read `req.body` only (`passReqToCallback`), and refuse a non-string `email` or `password` with a 400 rather than letting Prisma throw a 500. This also makes D7's `LoginDto` true in practice.
5. **Turn Swagger off in production, or put it behind auth.** `/swag-rwz` publishes every route and DTO, the production server addresses included.
6. **Make `GET permissions` and `/:id` admin-only** (B17's second half, D8). The frontend calls `permissions/me` since 2026-12-04, and a re-check at frontend `f31f0d4` on 2026-12-06 found nothing calling the other two, so it can be done now.

- **The frontend's share:** ✅ done 2026-12-06 (`47f989f`), the same day this task was written. Every response carries a Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a Referrer-Policy and HSTS, from `nginx-security-headers.conf`, checked against real nginx serving a build. The token sits in `localStorage`, so that CSP is its guard against XSS until (2) lands. **When (2) adds `POST logout`, it calls it** — the frontend tracks that as W18, and it is the only thing it still owes on B32.
- **Done when:** the sixth wrong password for one email within a minute answers 429; a token stops working after its owner's password changes or the account is deleted; an unknown email and a wrong password take the same time; `POST login?email=…&password=…` with no body is a 400; `/swag-rwz` is not reachable in production; a MERCHANT token gets a 403 from `GET permissions`.
- **Refs:** D37, D7, D8, B17, `throttler.md`.

---

## P1 — features the frontend already calls

### B4. `POST transactions/topup` (create)

> **✅ Done 2026-11-30.**
>
> - **What was built:** `TopupController.create` and `TopupService.create`.
>   - MERCHANT only (`TOPUP_REQUESTER_ROLES`). The service also refuses the admins `RolesGuard` lets through.
>   - The merchant is the caller; the body's `userId` is ignored.
> - **The fee:** the merchant's INTERNAL / TRANSFERBANK / TOPUP fee, deducted from `nominal`.
>   - It is split by `splitFee` (`modules/transaction-shared/fee-split.ts`), the port this task asked for, shared with B6.
>   - `TransactionFeeService` reads the fee configuration from the database, on the master.
>   - No fee configured is a 422 `FEE_NOT_CONFIGURED`, not a zero fee.
> - **The rows:**
>   - a PENDING `TopUpTransaction`, with `TopupFeeDetail` rows in a disbursement's shape: MERCHANT, PROVIDER, INTERNAL and one per agent;
>   - `systemReference` in `apps/transaction`'s structured format;
>   - no balance movement.
> - **Decided:**
>   - **Agents can't top up** (403). `TopUpTransaction` has only a `merchantId`, and the frontend shows the form to merchants only.
>   - **`receiptImage` is an optional free label until B13.** It is stored as sent, or as an empty string.
> - **Differences from the plan below:**
>   - `nominal` is a decimal string (§4.1), so the frontend's number is a 422 until it sends a string.
>   - Each cut is rounded before the net is taken, and the shareholders' rounding residual goes to the largest share. So the stored amounts always add up to the cent, which `apps/config`'s calculators don't guarantee.
> - **Setup it needs:** the INTERNAL / TRANSFERBANK / TOPUP base fee (Super Admin › Base Fees), and a merchant fee on it per merchant. Production has neither yet. The dev seed has both for merchant1 and merchant2, but at zero fees.
> - **Tests:** `fee-split.spec.ts` (13), the create cases in `topup.service.spec.ts`, and `request-dto.spec.ts`.
> - **Verified live (2026-11-30):** 100,000 with a 1,000 internal fee and a 0.5% agent fee came out at a net of 98,500, with agent rows of 50 / 300 / 150 and no balance moved. A JSON number for `nominal`, and a merchant with no top-up fee, each got a 422.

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

> **✅ Done 2026-11-30.**
>
> - **Approve**, in one transaction:
>   - PENDING → SUCCESS, with `paidAt` and `settlementAt` set to now;
>   - then `TOPUP_APPROVED` through `@app/balance`'s `BalanceService.post()`. The merchant's AVAILABLE gains `netNominal`, and INTERNAL and each agent their cuts;
>   - the provider's fee gets no leg, and a zero cut gets none either;
>   - the legs come from the row's own fee rows, so the merchant is credited what it was shown at create.
> - **Reject:** PENDING → CANCELLED, with no ledger write.
> - **Status values, decided:** SUCCESS and CANCELLED. CANCELLED rather than FAILED, so an admin's rejection reads differently from a failure; and the frontend already shows no buttons on a CANCELLED row.
> - **Exactly once:** the status change is a conditional update (`WHERE status = PENDING`), so a second approve or reject is a 409 and an unknown id a 404. The ledger's unique key is a second guard.
> - **Recorded:** a `TransactionAudit` row (`source: 'admin'`); the admin is `updatedBy` on the row and `createdBy` on the entries.
> - **Tests:** the approve and reject cases in `topup.service.spec.ts`, and `balance-movement.spec.ts`, which runs `TOPUP_APPROVED` through the real ledger validation.
> - **For the frontend:** show both buttons on PENDING rows only. The SUCCESS row's reject and the FAILED row's approve answer 409.
> - **Verified live (2026-11-30):** an approval credited the merchant +98,500, the house +1,000 and the agents +50 / +300 / +150. Two approvals sent at the same instant got one 201 and one 409, and credited once. A rejection moved nothing; an unknown id got a 404.

- **Frontend:** `approveTransactionTopUp()` / `rejectTransactionTopUp()` in `src/api/transaction-top-up.api.ts:12,18`. The buttons are admin-only.
- **Contract:** `StatusTopUp = { topupId: number }` for both.
- **Today:** neither route exists (rows 32, 33).
- **Build:**
  - **Approve:** in one transaction, set the status, then post the credit legs through `BalanceService.post()` (`BalanceReasonEnum.TOPUP_APPROVED`, `BalanceSourceTypeEnum.TOPUP`). Follow `disbursement-common.service.ts`. Refuse anything not PENDING.
  - **Reject:** status only, with no ledger write; a top-up moved no money. Refuse anything not PENDING.
  - **Status values:** decide which `TransactionStatusEnum` each ends in. Likely `SUCCESS` for approve, and `FAILED` or `CANCELLED` for reject. The frontend's status tabs use the same five values.
- **Done when:** approve credits the right buckets once (a second approve is refused); reject moves nothing; both are admin-only (B2).

### B6. `POST transactions/withdraw` (create), and settle D21's contract

> **✅ Done 2026-11-30.** D21's contract was decided first.
>
> - **The body:** `{ nominal: string, paymentMethodName: "TRANSFERBANK" | "USDT", bankCode?, accountNumber?, accountHolderName? }`.
>   - The bank fields are for TRANSFERBANK only. `bankCode` is the `name` from `common/div?div=BANK`; an unknown or e-wallet code is a 422. `accountNumber` must match `^\d{8,17}$`.
>   - A USDT withdrawal that sends any bank field is a 422.
>   - `userId` is ignored.
> - **The holder:** the caller, a MERCHANT or an AGENT (`WITHDRAW_REQUESTER_ROLES`). `userRole` stores its role.
> - **The fee:**
>   - **a merchant's bank withdrawal:** its TRANSFERBANK / WITHDRAW fee, added on top. The provider is routed from that fee; exactly one provider is required, and more than one is a 422;
>   - **an agent's withdrawal, or any USDT one:** no fee, with INTERNAL as the provider. The schema has nowhere to configure either fee; see B30 to decide.
> - **The reservation:** the row and `BalanceService.reserve()` in one transaction. Short of AVAILABLE is a 422 `INSUFFICIENT_BALANCE`, rolled back, so no row is written.
> - **`libs/balance`:** `post()` and `reserve()` now take a structural `BalanceWriteTx`, which both apps' generated clients satisfy. The dashboard couldn't pass its own client before, and a second balance writer was the alternative.
> - **Tests:** the create cases in `withdraw.service.spec.ts`, `request-dto.spec.ts` (including the frontend's current body, which gets a 422) and `transaction-wiring.spec.ts`.
> - **Differences from the plan below:**
>   - `accountHolderName` is optional and not checked against the bank.
>   - Both creates answer 201 with the new row in `data`.
> - **Verified live (2026-11-30):**
>   - 50,000 reserved 51,900, routed to MOTIONPAY, and moved AVAILABLE and RESERVED by exactly that;
>   - more than AVAILABLE got a 422 with no row written;
>   - an agent's two USDT withdrawals sent at the same instant, worth more than its balance together: one reserved, one refused;
>   - each bad body got a 422 naming its field.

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

> **✅ Done 2026-11-30 for `MANUAL` approval.** `API` approval is its own task now, B31.
>
> - **Approve, `MANUAL`:**
>   - PENDING → SUCCESS, with `paidAt` and `settlementAt` set to now, and `additionalInfo: { approvalMethod: 'MANUAL' }`;
>   - then `PAYOUT_COMPLETED`: the holder's RESERVED loses `netNominal`, and INTERNAL and the agents gain their cuts in AVAILABLE.
> - **Approve, `API`:** a 422 `NOT_IMPLEMENTED`, before anything is read.
> - **Reject:** PENDING → CANCELLED, and `PAYOUT_FAILED` returns the reservation to AVAILABLE.
> - **`approvalMethod`** is in the DTO now, and required.
> - **The ids:** the numeric `id`, as a number or a numeric string, so the frontend's `String(record.id)` works.
> - **Exactly once, PENDING only:** as in B5.
> - **No reservation:** a withdrawal with no `PAYOUT_RESERVED` entry is a 409. Only a row from before this flow could lack one, and correcting it needs B12.
> - **Tests:** the approve and reject cases in `withdraw.service.spec.ts`, and `balance-movement.spec.ts`.
> - **For the frontend:** disable "Approve via API" on every row, not only USDT rows. ✅ Done 2026-12-04: it is hidden on every row, behind `APPROVE_VIA_API_AVAILABLE`, which the frontend flips when B31 lands.
> - **Verified live (2026-11-30):**
>   - a rejection returned all 51,900;
>   - a `MANUAL` approval took it out of RESERVED and credited the house 600 and the agents 10 / 60 / 30;
>   - `API` got a 422 and left the withdrawal PENDING;
>   - a second approval got a 409;
>   - afterwards, every balance snapshot still equalled the sum of its ledger entries.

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

> **✅ Done 2026-12-03: built (option b), as "settle the selected rows' merchants now, under their policies".** It corrects 2026-12-01's removal, below, which the frontend was never asked about: it wants the action.
>
> - **What was built:** `SettlementService.settle` and `POST settlement/settle` (`modules/settlement/settlement.controller.ts:121`), with `SettleUnsettledDto` and its result DTOs in `modules/settlement/dto/settle-unsettled.dto.ts`.
> - **The body is the frontend's:** `{ ids: string[] }`, the rows' `id`, strings or numbers, 1 to 500.
> - **What it does:**
>   1. it groups the selected purchases by merchant and payment method;
>   2. for each group, it works out what the engine will do now, with the engine's own lookups (`resolveCutoff`'s policy query, `resolveWindow`'s window rule) and functions (`settlementCutoff`, `settlementReleaseAt` from `apps/settlement/src/policy`);
>   3. for each group with a due row, it adds a `SettlementRun` due now, with `createdBy` the admin, unless a PENDING run for that merchant and method is already waiting;
>   4. `apps/settlement`'s runner claims it within about 2 minutes and settles it like any run, PENDING → AVAILABLE in the same transaction.
> - **It moves no money itself, and the policy still decides.** Each row comes back as `DUE`, `NOT_DUE_YET` (with `releaseAt`), `ALREADY_SETTLED`, `NOT_SETTLEABLE` (with the reason) or `NOT_FOUND`, together with the runs, and a message written to be shown as a toast. `statusCode` is 201 when a run was queued and 200 when none was.
> - **A run settles everything due for its merchant and method,** not only the selected rows, because that is the engine's unit. The frontend's confirm should say so.
> - **What 2026-12-01's reasons still say:** a hand-started run changes nothing for a row that isn't due. True, which is why Settle says `NOT_DUE_YET` and when instead of pretending. It helps a row that was due at an earlier boundary and missed that run, for example because its fee breakdown or policy was fixed after it, or the run failed. Without it, such a row waits for the next boundary, a day away on a daily policy.
> - **Rules:** a RUNNING run doesn't count as waiting, since it took its cutoff when it started. The run is per method, so the method's own policy applies before the merchant's `'*'`, which agrees with B14.
> - **Tests:** `settle.spec.ts`, 22 tests, and the live run in `dashboard-migration.md`'s 2026-12-03 (fifth change) block, where the real runner settled exactly the `DUE` rows.
>
> **2026-12-01, superseded: removed (option a).** Kept as the history of the decision.
>
> - **What changed:**
>   - `POST settlement/settle` is gone, together with `SettleUnsettledDto` and the service method.
>   - `GET settlement/settled` and `/unsettled` stay, so the Unsettled tab still lists what is waiting.
>   - The frontend removes the Settle buttons, both the per-row one and the bulk one.
> - **Why not option b, "settle this merchant now":** a run started by hand would change nothing for almost every row on that tab.
>   - `SettlementService.settle` claims only purchases whose `paidAt` is before the policy's cutoff at that moment. A purchase that isn't ripe stays unsettled whatever run is started.
>   - A ripe purchase is claimed by the next boundary's run anyway, backlog included. That covers a run the sweeper gave up on, which is the only case an extra run would help.
>   - Rows that stay unsettled for good need their cause fixed, not another run. A purchase with no fee breakdown is never claimed, and a merchant with no policy or upstream window in force is skipped.
>   - The engine settles per merchant and payment method, never by chosen rows. A Settle button on one row would promise something the engine doesn't do.
> - **What an admin does instead:** nothing for a normal row, which settles at its next boundary. A row older than its policy allows points at one of the causes above.
> - **Tests:** nothing else called the route. The dashboard suite, including `roles-coverage.spec.ts`, passes.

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
- **What the admin sees (2026-11-30):** a success toast ("Callback resent to provider!", "Status refreshed!", "Merchant notified!"), so an admin believes a merchant was notified when nothing was sent. The frontend disabled or re-labelled each button once we decided (2026-12-04): Settle and Resend Callback show our real outcome message, Refresh Status is disabled with a "Not available yet" tooltip, and Notify Merchant appears only where we act on it. Tell the frontend when refresh-status becomes real.
- **Build:** these act on provider and merchant integrations that live in `apps/transaction`. Expose them there, or in a shared lib the dashboard can call. The dashboard has no TCP client.
  - **`refresh-status`:** ask the provider for the current status, and apply it through the same code path as a callback. For payouts this is B10's status inquiry.
  - **`resend-callback`:** re-run our processing of the provider's last callback. Define what that means per provider, or drop it if `refresh-status` covers it.
  - **`notify-merchant`:** re-send our webhook to the merchant's `payinUrl` / `payoutUrl`, signed as usual.
- **Ids:** same Int-versus-string question as B7.
- **Done when:** each action has a real effect and an audit trail, or is removed together with its button.

> **✅ Done 2026-12-03: resend-callback is built, for purchases and payouts, for every provider whose callback the system reads.** It corrects 2026-12-01's removal, below: the frontend wants the action.
>
> - **What was built:** `PurchaseService.resendCallback` and `DisbursementService.resendCallback`, at `POST transactions/purchase/resend-callback` and `…/disbursement/resend-callback`, with the frontend's bodies.
> - **What it does:**
>   1. it reads the provider's newest callback logged for the transaction (`WebhookLog`, matched by `apps/transaction`);
>   2. it maps it with that provider's own mapper (`apps/transaction/src/upstream/stored-callback.ts`), checking it against the provider's schema again;
>   3. it applies it to a PENDING row exactly as the live callback would.
>
>   For a purchase: the status, the payment time, the fee rows and `PAYIN_CAPTURED` on SUCCESS, then the merchant's notification. For a payout: the status, the provider's reference, `paidAt` (when the callback arrived) on SUCCESS, the reservation consumed or returned, then the merchant's notification.
> - **Providers:** purchases, MotionPay QRIS; payouts, MotionPay Transfer (`TRANSFERBANK`) and Biller (e-wallets), Jatelindo and SBI. NOBU has no callback route, so it's a 422.
> - **Shared so the replay is the live path, not a copy:**
>   - `calculatePurchaseFee` and `purchaseFeeDetailRows` (`libs/microservice/src/purchase-fee.ts`), now also used by `apps/config` and `apps/transaction`;
>   - `buildPayinCaptured` (`libs/balance/src/balance.payin.ts`), now also used by `apps/transaction`;
>   - the five translators' mappings, split unchanged into pure `*.callback.mapper.ts` files.
>
>   §1 is kept: the dashboard imports them by path and calls no service.
> - **Exactly once:** the write is conditional on PENDING, as the live callbacks' are. A late live callback then answers "already terminal", and a second resend is a 409.
> - **Answers:** 200 with a message saying what was applied and whether the merchant heard; 404; 409 unless PENDING; 422 `NO_STORED_CALLBACK`, `CALLBACK_NOT_REPLAYABLE`, `CALLBACK_NOT_FINAL`, or `FEE_NOT_CONFIGURED` for a paid purchase whose merchant has no fee configuration (where the live path credits the gross with no fee rows).
> - **Recorded:** a `TransactionAudit` row (`admin:resend-callback`), the callback and `callbackReplay` in `metadata`, and the admin as `createdBy` on the fee rows and ledger entries.
> - **2026-12-01's reasons, answered:**
>   - the stored callback is unverified, but the replay trusts it exactly as much as the live path did when it arrived. Open decisions question 4 covers both;
>   - it acts only on PENDING rows, the one case where a stored callback matters;
>   - refresh-status asks the provider now, while resend re-applies what the provider already said. Both stay.
> - **Tests:** `resend-callback.spec.ts`, 20 tests; `stored-callback.spec.ts`, 13 tests, which map each provider's payload both ways and expect the same; `purchase-fee.spec.ts`, 5 tests; `balance.payin.spec.ts`, 3 tests. The live run replayed callbacks that `apps/transaction`'s real webhook services had logged, for every provider above, and matched a purchase and a payout the live path settled, fee row for fee row and leg for leg.
>
> **✅ Done 2026-12-01, except refresh-status, which moves to B10.** *(resend-callback's row is superseded by the 2026-12-03 block above.)*
>
> | Action (purchase and disbursement) | Decision | Today |
> |---|---|---|
> | `notify-merchant` | Kept and built | Re-sends the notification the callback sent, with an audit row |
> | `resend-callback` | Removed on 2026-12-01; restored and built on 2026-12-03 | Re-applies the provider's last logged callback to a PENDING row |
> | `refresh-status` | Kept, built with B10 | 422 `NOT_IMPLEMENTED`. The frontend disables the button |
>
> - **`notify-merchant`, what was built:**
>   - `MerchantNotificationService` (`modules/transaction-shared/merchant-notification.service.ts`), used by `PurchaseService.notifyMerchant` and `DisbursementService.notifyMerchant`.
>   - **The body:** built by `buildPayinWebhookBody` and `buildPayoutWebhookBody`, new in `libs/microservice/src/merchant-webhook.ts`. `apps/transaction`'s two webhook services now build theirs with the same functions, so a re-send is the notification the callback sent. A spec pins both builders to the inline code they replaced.
>   - **How it's sent:** as the original is, a plain JSON POST with no signature header and a 10-second timeout.
>   - **Which rows:**
>     - a purchase only when SUCCESS, the only status a merchant is ever notified of;
>     - a disbursement once final: SUCCESS, FAILED, EXPIRED or CANCELLED;
>     - anything else is a 409, and an unknown id is a 404.
>   - **Answers:**
>     - 200 "Merchant notified" when the merchant's endpoint answers 2xx;
>     - 422 `WEBHOOK_URL_NOT_SET` when the merchant has no URL of that kind, and nothing is sent;
>     - 502 `MERCHANT_WEBHOOK_FAILED` otherwise, naming the HTTP status, the timeout or the unreachable host.
>   - **Audit trail:** one `TransactionAudit` row per attempt.
>     - Its `source` is `admin:notify-merchant`, or `admin:notify-merchant:failed`.
>     - Both status columns hold the same status, since a re-send changes none.
>     - `createdBy` is the admin.
>   - **Ids:** `purchaseId` and `disbursementId` are the numeric `id`, as a number or a numeric string, as for `withdrawalId`. The frontend's `String(record.id)` works unchanged.
> - **`resend-callback`, why it was removed (superseded on 2026-12-03, see above):**
>   - The stored callback was never verified: since `503a602`, nothing re-reads the provider. Replaying it could only re-apply an unverified body.
>   - A row that is already final ignores it anyway, because of the idempotency guard.
>   - Refresh status is the real version of this action.
> - **`refresh-status`, why it isn't built yet:**
>   - **It needs a status inquiry per provider:** MotionPay QRIS, Transfer and Biller, Jatelindo and SBI; NOBU isn't integrated (B16). These calls live in `apps/transaction`, behind the provider credentials. For payouts this is B10's item 1, and the purchase half is the same work.
>   - **The dashboard calls no other service** (`dashboard-migration.md` §1). Reaching those calls needs that rule changed, or a request the transaction app picks up on its own.
>   - **It brings back a provider read that `503a602` removed** from the webhook services, which is the backend dev's call.
>   - Until then it answers 422 `NOT_IMPLEMENTED`, as `API` approval does until B31.
> - **Difference from the plan above:** the notification is not "signed as usual", because nothing is signed today. Outbound signing is Step 13 of `docs/merchant/merchant-signature-implementation.md`, which is on hold. When it lands, both senders get it from the one shared place.
> - **Tests:**
>   - `merchant-notification.service.spec.ts`, 8 tests against a real local HTTP server: delivered, refused, unreachable, timed out, and no URL;
>   - `notify-merchant.spec.ts`, 20 tests: the statuses, the bodies, refresh-status's 422 and the ids;
>   - `libs/microservice/src/merchant-webhook.spec.ts`, 9 tests pinned to the old inline bodies;
>   - `apps/transaction/src/api-v1/merchant-webhook-body.spec.ts`, 2 tests against the schemas the merchant API documents;
>   - the wiring spec, which now boots both modules.
>
>   All 789 tests in dashboard, libs, transaction, settlement and config pass. `tsc` is clean for the dashboard, and no app gained a type error. The 7 suites that fail without a running stack or the `@nestjs/schedule` package fail the same way without this change.
> - **Not done:** a live run against a database, because Docker wasn't running.

### B10. Resolve payouts that stay PENDING

> **2026-12-01: B10 now also covers B9's `refresh-status`, for purchases and disbursements.** Both routes exist and answer 422 `NOT_IMPLEMENTED`.
> - Item 1 below is the payout half.
> - The purchase half is a QRIS status read, such as MotionPay's `getQrisStatus`, applied as a callback would be.
> - Decide first how the dashboard reaches the provider calls: its §1 ground rule allows no inter-service call.
>
> **2026-12-02: split in the Suggested order.** Items 2 and 3 below need no decision and are item 6 there. Item 1 and refresh-status wait for the §1 decision. Since B12, a balance adjustment refuses to release a reservation a PENDING payout still holds, so item 2 is the only way to resolve one.
>
> **✅ Items 2 and 3 done 2026-12-02.** Item 1 and refresh-status are still open.
>
> - **What was built:**
>   - `POST transactions/disbursement/resolve` and `GET transactions/disbursement/stuck` in `modules/disbursement/disbursement.controller.ts`, with `TRANSACTION_OPERATOR_ROLES`;
>   - the logic in `DisbursementService.resolve` and `.findStuck`;
>   - the shapes in `dto/resolve-disbursement.dto.ts`.
> - **Resolve:** `{ disbursementId, status: SUCCESS | FAILED, reason, evidence? }`. In one transaction it:
>   - moves the row out of PENDING with an `updateMany` conditional on PENDING, as `markFailed` does. SUCCESS sets `paidAt`, FAILED leaves it null;
>   - refuses a payout with no `PAYOUT_RESERVED` entry (409), as the withdrawal routes do;
>   - posts `PAYOUT_COMPLETED` or `PAYOUT_FAILED` from `@app/balance`'s shared builders, reading the fee rows the way `postPayoutOutcome` does. `createdBy` is the admin;
>   - adds a `TransactionAudit` row with `source: 'admin:resolve'`;
>   - writes `{ status, reason, evidence, resolvedBy, resolvedAt }` into `metadata.manualResolution`, because `TransactionAudit` has no column for a reason.
>
>   After the commit it notifies the merchant, as the callback does. A notification that fails doesn't undo the resolve: the answer carries `merchantNotification: { delivered, detail }`, and notify-merchant can try again. A payout no longer PENDING is a 409, and an unknown one a 404.
> - **Stuck list:** PENDING payouts older than `olderThanHours` (24 by default), oldest first, paginated. It has no date window, unlike the listing, whose default 7 days would hide exactly the oldest. Read from the primary, so a resolved payout drops off at once.
> - **`libs/balance`:** `buildPayoutCompleted`, `buildPayoutFailed` and `feeCreditLegs` (`balance.payout.ts`), with `BalanceMovementError`.
>   - `apps/transaction`'s `postPayoutOutcome` and the dashboard's withdrawal builders now use them, so the same outcome moves the same money whoever records it.
>   - The dashboard's existing movement spec passes against them unchanged.
> - **`apps/transaction`:**
>   - the payout callback's write is now conditional on PENDING, so a callback that read the row before an admin resolved it posts nothing and notifies nobody;
>   - a callback naming a different final status from the one recorded is ignored, as before, but logged as a warning, since it means a resolve may have been wrong.
> - **Differences from the plan below:**
>   - **The contradiction warning** is new.
>   - **The reason goes into `metadata`,** for want of a column.
>   - **No minimum age before a resolve.** Any PENDING payout can be resolved, and the stuck list only helps find them.
>   - **Disbursements only.** A withdrawal is already resolved by approve or reject.
>   - **A payout with no reservation can't be resolved here.** A row from before `ddb6778` would need the backend dev.
> - **Frontend:** ✅ built 2026-12-06 (`0ad35a8`). Transaction › Disbursement has an All payouts tab and a Stuck tab for admins, with the stuck count on the tab and `?tab=stuck` linking to it, and Resolve on every PENDING row in either tab: SUCCESS or FAILED, a mandatory reason, optional evidence, then a confirm saying what happens to the reserved money. Our message is shown as written, as a warning when `merchantNotification.delivered` is false, and a refused resolve keeps the dialog open. The frontend compared `resolve-disbursement.dto.ts` field by field on 2026-12-06 and found it identical, `olderThanHours`'s 1-to-8760 range included.
> - **Tests:**
>   - `disbursement-resolve.spec.ts`, 13 tests;
>   - `balance.payout.spec.ts`, 5 tests;
>   - 2 new in `disbursement.webhook.service.spec.ts`: the conditional write and the warning;
>   - the wiring spec, which now boots the disbursement module with the ledger writer.
>
>   All 830 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean.
> - **Run against a real Postgres, 20 of 20 checks:** PGlite with all 27 migrations, the real services, and a local HTTP endpoint as the merchant's webhook. It also drove `apps/transaction`'s real payout callback on the same database, checking:
>   - that a callback racing a resolve posts nothing;
>   - that a contradicting callback is warned about;
>   - that a callback-settled payout posts the same legs as a resolved one.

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

> **✅ Done 2026-12-01.**
>
> - **What was built:**
>   - both routes in `modules/user/user.controller.ts`, with `DASHBOARD_ROLES`;
>   - the logic in `UserProfileService.updateProfile` and `.changePassword`;
>   - the bodies in `dto/update-profile.dto.ts` and `dto/change-password.dto.ts`.
>
>   Both act on `authInfo.userId` only and take no id.
> - **`POST user/change-password`:**
>   - Success is `ResponseDto<null>` with status `UPDATED`. As with the other POST actions, the HTTP status is 201.
>   - A wrong current password is a **422** `VALIDATION_FAILED` with `fields: { currentPassword: 'currentPassword does not match' }`.
>   - A new password under the role's minimum is a 422 on `newPassword`, worded like class-validator's own message.
>   - The new hash is only written over the hash that was checked. If the password changed in between, for instance through a SUPER_ADMIN reset, the answer is a 409 and nothing is written.
>   - Tokens already issued stay valid until they expire, because the JWT carries no password version to revoke them by.
> - **`PATCH user/profile`:**
>   - It answers the saved `ProfileDto`. That is read from the primary database, so a lagging replica can't show the old values.
>   - `email` is written only when it changed. An address another user holds, including a deleted user, is a 422 with `fields: { email: 'email is already registered' }`. If two saves race for one address, the unique index answers 409.
>   - `name` goes to `AdminDetail.fullname` (SUPER_ADMIN, ADMIN), `AgentDetail.fullname` or `MerchantDetail.businessName`.
>   - **Validation:** `name` must not be empty and is at most 100 characters; `email` must be a valid address of at most 255. These are the column widths. Other fields in the body are dropped.
> - **Differences from the plan below:**
>   - **ADMIN also needs 16, not only SUPER_ADMIN.** `CreateAdminDto` already creates admins at 16, so 8 would let an admin drop below the bar they were created at. AGENT and MERCHANT stay at 8, their registration minimum. The frontend raised its rule to 16 for both admin roles on 2026-12-04.
>   - **A named principal still on its provisioning password gets a 409.** Its row holds `UNSET_PASSWORD`, which can't be verified, and `named-principals.md` keeps the provisioning path apart from every other. The message points to `POST super-admin/reset-password`, as the warning at its sign-in already does.
>   - **The 409 for a password changed in between** is new; the plan didn't cover it.
> - **Tests:** `user-profile.service.spec.ts`, 19 tests, using real argon2 hashes and the app's real validation pipe. All 87 dashboard specs pass, and `tsc` and ESLint are clean.
> - **Not done:** a live run against a database, because Docker wasn't running on 2026-12-01.

- **Frontend:**
  - `changeMyPassword()` and `updateMyProfile()` (`src/api/user.api.ts:11,15`), on My Profile.
  - The frontend shows these forms unconditionally (`cdb3dcb`), so against the real backend they answer 404. **Decided 2026-11-29: they stay shown, not gated,** since this is the next task.
  - **The minimum length:** ✅ settled 2026-12-04. The frontend's New Password rule asks for 16 characters for SUPER_ADMIN and ADMIN and 8 for the others, in the form, the hint and the mock, which also refuses a wrong `currentPassword` with our 422. Before that it was 8 for every role, so SUPER_ADMIN saw the 422 below.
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

> **✅ Done 2026-12-02.**
>
> - **What was built:**
>   - `POST balance/adjustment` and `GET balance/adjustment` in `modules/balance/balance.controller.ts`, with `BALANCE_ADJUSTMENT_ROLES` (SUPER_ADMIN, ADMIN);
>   - the logic in `BalanceAdjustmentService` (`balance-adjustment.service.ts`);
>   - the shapes in `dto/balance-adjustment.dto.ts`.
> - **`POST`:**
>   - **The body:** one holder (`MERCHANT`, `AGENT`, or `INTERNAL` with id 0), one to three legs on different buckets, a mandatory `reason` and an optional `evidence`.
>   - **What it writes:** each leg is a `BalanceAdjustment` row plus one `MANUAL_ADJUSTMENT` entry for it (`sourceType: ADJUSTMENT`, `sourceId` the row's id), posted through `@app/balance`. Everything commits in one transaction.
>   - **The answer:** the saved adjustments, each with its `entryId` as a string, and the holder's balance afterwards.
>   - **`createdBy`:** the caller's id from the token, passed explicitly, because `BalanceAdjustment` isn't in the audit extension's model list.
> - **`GET`:** the history, newest first and paginated, for one holder (`holderType` and `holderId` together) or for all.
> - **Guards, all inside the transaction:**
>   - **Below zero:** a debit larger than its bucket holds is a 422 `INSUFFICIENT_BALANCE`. Each bucket the request touches is locked first, in the ledger's own order.
>   - **Pending payouts:** a RESERVED debit may not release what the holder's PENDING disbursements and withdrawals still hold. Also a 422.
>   - **Second clicks:** an identical adjustment (same holder, bucket, direction, amount and reason) saved in the last minute is a 409. Adjustments for one holder are serialized by an advisory lock.
>   - **Unknown holders:** an unknown merchant or agent is a 404, and an INTERNAL id other than 0 is a 422.
> - **Differences from the plan below:**
>   - **The pending-payout guard is new.** The plan said B12 "is needed for the PENDING-payout case". It can't serve there: an adjustment moves money but leaves the payout PENDING, so the payout's later callback, or a withdrawal's reject, would move the same money again. B12 refuses that, and B10's manual resolve (Suggested order item 6) is the fix for a stuck payout. Stranded reservations, whose transaction is already final, can be released.
>   - **The duplicate guard is new.** An adjustment's entry is keyed by its own new id, so the ledger's unique key can't catch a double submit.
>   - **A request can have more than one leg,** so a move between buckets can't half-happen.
>   - **Deleted merchants and agents can be adjusted,** and so can PENDING.
> - **Tests:**
>   - `balance-adjustment.service.spec.ts`, 20 tests, with the real ledger writer and the app's real validation pipe;
>   - the wiring spec, which now boots the balance module.
>
>   All 337 tests in `apps/dashboard` and `libs` pass, and `tsc` and ESLint are clean.
> - **Run against a real Postgres:** Docker wasn't running, so the run used PGlite from `node_modules`, with all 27 auth, config and transaction migrations. It drove the real service, ledger writer and generated client: 21 of 21 checks. Not covered: two admins at the same instant, since PGlite runs one session at a time.

- **Why:** the only way to correct a balance. It is needed for the PENDING-payout case above, and for the earlier stranded reservations (`2427cc7`). `BalanceAdjustment` exists in the schema (Step 1), but nothing writes it.
- **Build:**
  - A POST that writes a `BalanceAdjustment` and its movement in one transaction, with a mandatory reason, `createdBy` from the CLS auth context, and SUPER_ADMIN/ADMIN only.
  - A GET for the adjustment history per holder.
  - Serialize `BalanceEntry.id` (a `BigInt`) as a string: `JSON.stringify` throws on it, and only at runtime.
- **Frontend:** ✅ built 2026-12-06 (`3b72dee`). Super Admin › Balance Adjustment for SUPER_ADMIN, Admin › Balance Adjustment for ADMIN, one page either way: pick a merchant, an agent or the house, see its balance, enter one to three legs on different buckets, a mandatory reason and optional evidence, confirm, and read the holder's new balance; the history below filters by holder and pages on us. The frontend checked `balance-adjustment.dto.ts` field by field against its own types on 2026-12-06 and found them identical, `entryId`-as-string included, so this contract is settled rather than proposed. Its mock reproduces our refusals in our own order, the 409 duplicate and `INSUFFICIENT_BALANCE` included.

### B13. File upload and storage for merchant documents and top-up receipts

> **⏸ Deferred on 2026-11-30, to a future release.** Decided with B4–B7: file upload is a feature far in the future. Until then:
> - `receiptImage` is an optional free string on `POST transactions/topup`, stored as sent;
> - `ktpImage` and `siupFile` keep storing the file's name;
> - the frontend's upload field stays commented out (`src/pages/transaction/top-up/index.tsx:634`), and it no longer sends `String(values.receiptImage)`, which used to send the literal `"undefined"`: ✅ fixed 2026-12-01 (`27435c2`), which leaves `receiptImage` out of the body altogether. Checked again 2026-12-06.
>
> The plan below stands for when it is picked up.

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

> **🔍 Built 2026-12-03, held for the backend dev's review.** It changes what the settlement engine claims. It is committed on `dev` as `636a870` and pushed, but is not in `main`: review it before the next `dev` → `main` merge, or revert `636a870` before that merge if it is turned down.
>
> - **The option:** the smaller one. A `'*'` run skips the methods its merchant has a policy of their own for. Fanning every mode out per method was not built.
> - **What was built**, in `apps/settlement/src/settlement/settlement.service.ts`:
>   - `methodsWithOwnPolicy()`: for a `'*'` run only, the merchant's method policies in force at the run's `now`, by the same test `resolveCutoff` uses;
>   - one line in `claimBatch()`'s SQL, `p."paymentMethodName" <> ALL($skipped)`. For any other run the list is empty, which changes nothing;
>   - the run summary log names `skippedMethods`.
> - **Edges:**
>   - **Counted only while in force:** a method policy that hasn't started, has ended or is retired doesn't count, so the `'*'` run settles that method until the method's terms apply.
>   - **A skipped method waits for its own runs.** If those never come (`FOLLOW_UPSTREAM` with no window, say), its purchases wait and show in the "money waiting that should have moved" query.
>   - **Unchanged:** method runs, and `'*'` `FOLLOW_UPSTREAM`, which never makes a `'*'` run.
> - **Also on the branch:**
>   - `docs/batch/settlement-explained.md` and `settlement-policy-explained.md`, where they described the old claim;
>   - a doc comment in the dashboard's run DTO;
>   - `resolveCutoff`'s ordering comment, which explained the sort wrongly.
> - **Tests:** `settlement.service.spec.ts`, new, 6 tests; the engine as it was fails 5. Live against PGlite, 9 of 9, with `apps/settlement`'s real runner and engine:
>   - D34's shape: the `'*'` `INSTANT` run left QRIS to its T+2 policy, whose run settled only the ripe purchase;
>   - upcoming, ended and retired method policies, another merchant's policy, and two method policies all behaved as above;
>   - the engine as it was settled the young QRIS purchase two days early on the same shape;
>   - the ledger and batch totals still add up.
> - **Still to do:**
>   1. the backend dev reviews it (Open decisions question 3);
>   2. if it is accepted, nothing more: it reaches `main` with `dev`. If it is turned down, revert `636a870` before `dev` is merged;
>   3. once it reaches `main`, tell the frontend to remove `detectOvertakeRisk()` and the banner, and mark D34 settled.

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
- **Done when:** each provider passes its UAT flow. Then remove it from `PROVIDERS_NOT_YET_INTEGRATED` in `@app/microservice`: since B24, that turns its `integrated` flag in `GET super-admin/provider-names` true, which is what the frontend's "not integrated yet" caution should read.

---

## P2 — backlog, decisions and hygiene

### B17. Split `GET permissions` into management and "mine" (D8)

> **✅ Done 2026-12-03, the backend half.** `GET permissions` stays open to every role until the frontend switches.
>
> - **What was built:** `GET permissions/me` in `modules/permission/permission.controller.ts`, declared before `:id` so "me" isn't read as an id; `PermissionService.findMine`.
> - **What it returns:** the rows whose `roleId` is the caller's role, from the verified token, live rows only, in id order. The shape is `GET permissions`'s.
> - **A row with no role is left out.** A permission is a standalone row that gets assigned to a role separately (`legacy-microservices.md`), and `roleId` also goes null when its role is deleted (`ON DELETE SET NULL`). Either way it is assigned to nobody.
> - **Unchanged:** `GET permissions` and `GET permissions/:id`, still `DASHBOARD_ROLES`.
> - **Item 1 is done (2026-12-04, `03a3c34`):** `getPermissionByAuthInfo()` calls `GET permissions/me`, and the frontend's mock answers it with the signed-in account's own role's rows. It also fixed a timing bug of its own: the ability guard used to set the ability in an effect's cleanup, so it lagged one change behind and stayed empty after login.
> - **Still to do, item 2, and nothing blocks it:** `GET permissions` and `/:id` become admin-only. Doing it the other way round would have left every agent and merchant session with no menu, which is why it waited. Re-checked 2026-12-06 at frontend `f31f0d4`: nothing calls either route — `fetchPermissionAll()` and `fetchPermissionById()` in `src/store/permission.ts` still have no caller — so the change breaks nothing. It is also B32's part 6.
> - **Tests:** `permission.spec.ts`, 10 tests, including all three routes through Nest's router over HTTP. Live against PGlite: each role gets its own rows, and the deleted and unassigned rows go to nobody.

- `GET permissions` returns every permission row to every caller. The frontend uses the same URL both to build the signed-in user's ability (menu) and for "all permissions".
- Add `GET permissions/me`, scoped to the caller's role, and keep `GET permissions` admin-only for management. The frontend then points `getPermissionByAuthInfo()` at `/me`.
- The impact today is UI only: everyone gets the full menu client-side. The route roles in the frontend still hide pages.

### B18. Settlement run/batch history read endpoints

> **✅ Done 2026-12-03, and the shapes are settled since 2026-12-06.** They were a proposal until the frontend built the screens (`f6449fa`, 2026-12-06): Runs, Stuck runs and a batches drawer on Transaction › Settlement, with `batchId` narrowing the Settled tab to one batch. The frontend compared `settlement-run.dto.ts` field by field against its own types — `SettlementRunDto`'s 18 fields and `SettlementBatchDto`'s 9 — and found them identical, so the contract in `dashboard-migration.md`'s 2026-12-03 (third change) block is now in use rather than open to change.
>
> - **What was built**, in `modules/settlement` (`settlement.controller.ts`, `settlement.service.ts`, `dto/settlement-run.dto.ts`), all `TRANSACTION_OPERATOR_ROLES`:
>   - `GET settlement/runs`: filters for merchant, status, method (or `*`) and a `dueAt` range, newest boundary first;
>   - `GET settlement/runs/stuck`: the runs that need a person, oldest boundary first;
>   - `GET settlement/runs/:runId/batches`: one run's batches, 404 for an unknown run;
>   - `batchId` on `GET settlement/settled`: one batch's purchases.
> - **A run** carries status, `dueAt`, `attempts`, `claimedBy`, the timestamps and `failureReason`, with `batchCount` and the batches' summed totals, read once per page with a `groupBy`. **A batch** carries its count, totals, `sweptFrom` / `sweptTo` and `postedAt`.
> - **`attention`** on every run, by one rule:
>   - `FAILED`;
>   - `RETRIED`: claimed more than once, `RUNNING` with `attempts` over 1 or `PENDING` with any;
>   - `LEASE_EXPIRED`: `RUNNING` on its first attempt past the 15-minute lease, which means the sweeper isn't running;
>   - `OVERDUE`: `PENDING`, never claimed, an hour past `dueAt`, which means the runner isn't running.
>
>   The stuck view is every run with one of these. It folds in the documented "Is anything stuck?" query, and adds the attempt count that would have caught 10h.
> - **The notes from the plan, as built:**
>   - the run DTO says not to compute durations (10c);
>   - `batchCount` is counted, never read off ids (10f);
>   - the batch DTO states the 100-purchase cap and the 500 before `f562a5a`;
>   - `attempts > 1` is the `RETRIED` rule (10g, 10h).
> - **`apps/settlement`:** the sweeper's `STALE_AFTER_MINUTES` and `MAX_ATTEMPTS` moved into `settlement-run.constant.ts`, which the dashboard imports, so the stuck view and the sweeper can't disagree. The lease comment's stale "500 purchases per batch" is corrected.
> - **Differences from the plan:**
>   - **`LEASE_EXPIRED` and `OVERDUE` were added,** so the stuck view replaces the documented query rather than sitting beside it.
>   - **`batchId` on `settlement/settled` was added,** for a batch's purchases.
>   - **`FAILED` runs stay in the stuck view for good.** What should end that is Open decisions question 27.
>   - **A first failed attempt is flagged only once the sweeper returns it,** 15 to 20 minutes later. Its `failureReason` shows on the full list at once.
> - **Tests:** `settlement-runs.spec.ts`, 19 tests. Live against PGlite, 15 of 15:
>   - `apps/settlement`'s real runner and settlement settled 150 purchases into batches of 100 and 50, and the dashboard read them to the cent, id gap included;
>   - the real runner and sweeper took a failing run through 10h's cycle: `RETRIED` twice, while the documented query missed it, then `FAILED`;
>   - over HTTP with the app's pipe, filters, interceptors and role guard: 200, 404, 422, and 403 for a MERCHANT.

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
- **Decision on record:** out of dashboard scope, for a dedicated app. Until it exists, agree with the frontend to hide the page. The frontend tracks this as W15 (renumbered from W17 in its 2026-12-06 rewrite); the hide is not agreed yet.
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

> **✅ Done 2026-12-03.**
>
> - **What was built:** `GET super-admin/provider-names`, SUPER_ADMIN only like the rest of `super-admin/*`; `SuperAdminService.findAllProviderName` and `ProviderNameDto` (`super-admin/dto/provider.dto.ts`).
> - **What it returns:** one row per `ProviderNameEnum` name except `INTERNAL`, in enum order: `{ name, configured, active, integrated }`.
>   - `configured`: a `config.Provider` row exists, active or retired. These are the names `GET super-admin/provider` returns.
>   - `active`: configured and not retired.
>   - `integrated`: false for the names in `PROVIDERS_NOT_YET_INTEGRATED`, a new list next to the enum in `@app/microservice`: SBI and NOBU, until B16.
> - **Differences from the plan:**
>   - **A route, not a `common/div` value,** as Open decisions part 2 said.
>   - **`active` was added,** so the screen can tell a retired provider from one never configured without a second call.
>   - **`INTERNAL` is left out.** It can be neither activated nor retired.
> - **For the frontend:** ✅ done 2026-12-04 (`756efb6`). Activate New Provider builds its options from the rows where `configured` is false and its caution from `integrated`, and both hand-kept lists (`ACTIVATABLE_PROVIDER_NAMES`, `PROVIDERS_NOT_YET_INTEGRATED`) are gone. So a new enum name appears by itself, and B16 lifts the SBI/NOBU caution with no frontend change.
> - **Tests:** 3 in `super-admin.service.spec.ts`. Live against PGlite, the flags matched the table.

- The frontend keeps a hand copy (`ACTIVATABLE_PROVIDER_NAMES`) for Activate New Provider. It drifted the first time the enum grew (SBI, NOBU).
- A `GET super-admin/provider-names` (or a `common/div` value), listing the enum with a "configured" flag, would end the copy. It could also carry an "integrated" flag for B16.

### B25. Refuse retiring a provider that still has in-force windows

> **✅ Done 2026-12-03.**
>
> - **What was built:** a third query in `assertProvidersCanRetire()` (`super-admin/super-admin.service.ts`), beside the base-fee check: windows for the named providers that are not soft-deleted and whose `effectiveTo` is null or still ahead, so in force or upcoming.
> - **The refusal:** a 422 `VALIDATION_FAILED` on `[i].name`, naming each window as `METHOD LABEL`, with `from <date>` for an upcoming one, and saying to close them by setting `effectiveTo`.
>   - A provider with an active base fee as well gets both reasons in one message.
>   - A provider retired before this guard, with a window still in force, is told to re-activate it, close the windows and retire it again.
>   - Nothing is retired if any entry is refused, as before.
> - **A gap it exposes:** an upcoming window can't be removed, only shortened, because `effectiveTo` must be after `effectiveFrom` and no route deletes a window. So a provider with an upcoming window can be retired only once that window has passed. It is B22's question, for windows; see Open decisions question 13.
> - **Tests:** 7 in `super-admin.service.spec.ts`. Live against PGlite:
>   - windows in force, an upcoming window, a window plus a fee, and an already-retired provider were each refused;
>   - a provider retired once its windows were closed through the real window upsert.

- Retiring leaves a provider's settlement windows in force (`inForceWindowsByMethod` has no provider filter), and afterwards the window upsert refuses that provider, so they can't be closed.
- The frontend now tells admins to close windows first (`72b523f`).
- Refusing retire while in-force or upcoming windows exist, as `assertProvidersCanRetire()` already does for active base fees, would make that the backend's rule.

### B26. Restrict the `'*'` `FOLLOW_UPSTREAM` fan-out to purchase methods

> **✅ Done 2026-12-03.**
>
> - **What was built:** `runsFor()` in `apps/settlement/src/settlement/enqueuer.service.ts` filters the fan-out's methods through `isPurchasePaymentMethod`.
> - **The list:** `PURCHASE_PAYMENT_METHOD_NAMES` in `@app/microservice`, which is QRIS, VIRTUALACCOUNT and DIRECTEWALLET. It is a hand copy of the methods `config.PaymentMethod` gives `PURCHASE`, because settlement has no config Prisma provider, as build-order finding 10b planned. The live run checks it against the table.
> - **Unchanged:**
>   - a policy that names a method itself, including a payout rail (B27);
>   - a `'*'` policy in another mode, which still claims every method (B14).
> - **Tests:** `enqueuer.service.spec.ts`, new, 16 tests; removing the filter fails three of them. Live against PGlite, on the engine seed's four windows:
>   - the new enqueuer logged no error;
>   - the one before it logged one `TRANSFERBANK` error per wildcard merchant per tick, for the same runs.
> - **Note:** `@nestjs/schedule` is in `package.json` and the lockfile but not installed in this checkout, so the spec mocks it, and `apps/settlement`'s `tsc` errors are all that. `npm ci` fixes it.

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

> **✅ The items with no decision in them, done 2026-12-03** (item 8 of the Suggested order). The rest of B30 waits on Open decisions questions 9, 10, 15–19 and 26.
>
> - **The fee cache** (`apps/dashboard`, `config-merchant.service.ts`): `upsertProvider` and `upsertAgentShareholder` drop the cached copy `apps/config` prices from after the commit, once per fee in the batch, deletes included, and not at all if the batch fails.
>   - Before, the drop ran inside the transaction, so a fee calculation in between could cache the old row again for the 6-hour TTL.
>   - The `D` branch skipped the drop entirely.
> - **Nobu's token:** `resolveToken()` reads under `NOBU`, the key the 401 refresh already used. With two keys, a token refreshed after a 401 went where no read looked.
> - **The dev seed:** the `MOTIONPAY` / `QRIS` / `TOPUP` row is gone. A dev database seeded earlier keeps it until reset; `dashboard-migration.md`'s 2026-12-03 (second change) block has the two `DELETE`s.
> - **The `INSTANT` wording:** `within about 10 minutes of capture`, built from `INSTANT_SLOT_MINUTES`.
> - **`ProviderDto`'s comment** is corrected.
> - **`docs/upstream/sbi.md`:** the route branch moved to §6's done list, and the two credential callouts corrected. The tracked `.env.example` carries the `SBI_*` keys empty, and git history shows no commit ever carried their values.
> - **The interval route** is removed, with its service method and `MerchantIntervalDto`.
> - **From B9's notes:**
>   - the comments on both webhook services, the three MotionPay callback services, the callback controller and a Jatelindo note say what the code does: since `503a602` the callback's status is written as it is, with the origin allowlist the only check;
>   - `askRetry` is removed. Nothing returns `retry: true` since `503a602`; a failure throws, and the controller answers 500 all the same.
> - **Tests:**
>   - `config-merchant-hygiene.spec.ts`, 8 tests; the service as it was fails all 5 cache tests;
>   - `nobu-qris.auth.service.spec.ts`, 2 tests; both fail with the old key.
>
>   Live against PGlite, 9 of 9:
>   - the real dev seeds produce no fee the dashboard's POST refuses;
>   - on a single connection, each cache drop only happens once a fresh read sees the committed change. The service as it was dropped while still inside the transaction;
>   - the interval route is a 404 over HTTP.

- **Dev seed:**
  - ~~**`MOTIONPAY` / `QRIS` / `TOPUP` in `DEV_BASE_FEES`** (`apps/config/prisma/seed/config-dev.seed.ts`). QRIS supports `PURCHASE` only, so the backend's own POST would refuse it. On a dev database, any edit to it from Base Fees fails.~~ ✅ Done 2026-12-03.
  - **`DEV_PROVIDERS` now activates SBI and NOBU on every dev reseed**, because it is derived from the enum. Fine, if intended.
- ~~**Settlement-policy DTO:** `settlement-policy.dto.ts:248` still derives `releases` as `"immediately on capture"` for `INSTANT`, which is a ten-minute slot.~~ ✅ Done 2026-12-03.
- ~~**`ProviderDto`'s comment** (`super-admin/dto/provider.dto.ts`) says `BaseFeeDto` omits `isActive` / `deletedAt`; it has carried both since `1f8fda1`.~~ ✅ Done 2026-12-03.
- **Callback principals:** `PROVIDER_CALLBACK_USER_ID` maps both SBI and NOBU to `SYSTEM_05`. Give NOBU its own (e.g. `RESERVED_01`, id 6), so audit columns tell them apart.
- ~~**Nobu token cache:** `NobuQrisAuthService.resolveToken()` caches Nobu's token under `providerName: ProviderNameEnum.SBI`.~~ ✅ Done 2026-12-03.
- ~~**`docs/upstream/sbi.md` §6** still lists "No SBI branch in `DisbursementService.route()`"; it exists since `7bd58d8`.~~ ✅ Done 2026-12-03.
- ~~**Leftover route:** remove `GET merchant/:merchantId/interval`. It returns only `{ userId }`, and nothing calls it.~~ ✅ Done 2026-12-03.
- ~~**`dashboard-migration.md` D3:** its write-up still says `RolesGuard` is "deliberately not registered".~~ ✅ Done 2026-11-30, with B1–B3.
- **Drop MERCHANT from `BASE_FEE_READ_ROLES`** (`auth/auth.constant.ts`) once the frontend's merchant config page loads `fee/config` for admins only (`useProviders()` in `config-merchant-provider/index.tsx`). Until then a merchant can read every provider's base rates. It is kept only so that page doesn't 403.
- **D10:** decide how to baseline migrations. The dev DB has tables from `db push`, but no migration history.
- **`MotionPay` / `Jatelindo` credentials removed from `apps/transaction/.env.test`** in `7bd58d8` remain in git history. The commit says to treat them as exposed: rotate them.
- **`totalFeeCut` is too large on every listing.** Raised 2026-11-30, not changed, per the dashboard's ground rule (§1). `mapFeeDetails` (`modules/transaction-shared/transaction.helper.ts`) sums every fee row, including the MERCHANT row, which holds the holder's own net rather than a fee. The frontend's tooltip defines it as "nominal minus net nominal". It affects purchases, disbursements and settlement, and now top-ups and withdrawals. The fix is to skip the MERCHANT row; it needs a go-ahead.
- ~~**Deleting a merchant fee or shareholder leaves `apps/config`'s fee cache stale.** In `config-merchant.service.ts`, the `D` branch of `upsertProvider` and of `upsertAgentShareholder` `continue`s past the Redis delete. A delete-only batch therefore leaves the deleted fee or shareholder in use for purchases and disbursements until the cache expires. The delete also runs inside the transaction, before the commit. Found 2026-11-30. The dashboard's own fee reads (B4, B6) go to the database and are unaffected.~~ ✅ Done 2026-12-03.
- **Decide: should agent and USDT withdrawals pay a fee?** Since B6 both pay none, because the schema has nowhere to configure one.
  - For agents, that would need a per-agent fee config, or a rule such as "the provider's base fee only".
  - For USDT, it would need a `USDT` `PaymentMethod` row with `WITHDRAW` in its types, and a base fee on it.

  `WithdrawService.feeConfig` is the one place to change.
- **Registrar 0% shareholder:** no new ones since B3, because `registerMerchant` no longer writes one. It still applies to merchants agents registered earlier, where the shareholder tab's even split gives those 0% rows a share. Decide whether the auto-split should skip 0% rows.

### B31. Withdrawal approval by `API`: a provider payout and its callback

- **Frontend:** "Approve via API" on the Withdrawal page sends `approvalMethod: "API"`. It is admin-only, and disabled for USDT rows.
- **Today:** a 422 `NOT_IMPLEMENTED` (B7). Admins approve `MANUAL` and pay outside the system.
- **Why it is more than a handler:**
  - The provider clients (MotionPay, Jatelindo, SBI) live in `apps/transaction`, and the dashboard calls no other app (`dashboard-migration.md` §1).
  - `apps/transaction`'s payout callbacks match `DisbursementTransaction` only, so a withdrawal a provider paid would never hear back.
  - The provider fee was charged at create, from the merchant's routed provider. Paying through a different provider changes the real cost.
- **Build:**
  1. **Decide where the call lives:** an internal endpoint or queue in `apps/transaction` that the dashboard calls, or the provider clients moved into a library.
  2. **Send** with the withdrawal's `systemReference` (32 characters, `apps/transaction`'s format) as the external id. The withdrawal stays PENDING and the reservation stays held until the provider answers.
  3. **Callback:** let the payout webhook match `WithdrawTransaction` too, and post `PAYOUT_COMPLETED` or `PAYOUT_FAILED` with `sourceType: WITHDRAW`, the movements `buildWithdrawCompleted` and `buildWithdrawReleased` already build.
  4. **Refuse USDT,** which has no address to pay to.
  5. **A payout the provider never confirms** has B10's problem, so build B31 with B10 or after it.
- **Done when:** an `API` approval pays out and settles the reservation on the provider's callback, a refused payout releases it, and USDT is refused.

---

## Suggested order

> **Reordered 2026-12-02,** while the backend dev is unavailable. Items 5–10 need no decision from them: each has its plan settled in this doc, in `settlement-batching-implementation.md`, or in the code it copies. Everything that does need a decision is in [Open decisions](#open-decisions), with the question to ask. The old item 5 (B10 and B12) is now split between items 5 and 6 and that section.

1. ✅ **B1–B3 together — done 2026-11-30.** They touched every controller once, and the frontend needed no change. B3's decision: agents no longer register merchants.
2. ✅ **B4–B7 — done 2026-11-30.** D21's contract was decided first. B7 covers `MANUAL` approval; `API` approval is B31. B13 is deferred to a future release.
3. ✅ **B11 — done 2026-12-01.** The frontend's forms work against it unchanged. ADMIN needs 16 characters, as SUPER_ADMIN does.
4. ✅ **B8 and B9 — done 2026-12-01, corrected 2026-12-03.** Notify-merchant was built on 2026-12-01. Settle and resend-callback were removed then, by mistake, and are restored and built on 2026-12-03: Settle queues a run for each selected merchant and method under its policy, and resend-callback re-applies the provider's last logged callback to a PENDING purchase or payout, for every provider whose callback the system reads. Refresh-status answers 422 until B10.
5. ✅ **B12 — done 2026-12-02.** Admin-only `POST` and `GET balance/adjustment`. Beyond the plan, it refuses to release a reservation a PENDING payout or withdrawal still holds, and a second identical submit within a minute. A stuck payout therefore still needs item 6.
6. ✅ **B10, the manual half — done 2026-12-02.** `POST transactions/disbursement/resolve` and `GET transactions/disbursement/stuck`. The payout movement builders are shared through `libs/balance`, and the payout callback's write is conditional on PENDING. Item 1 and refresh-status still wait for Open decisions question 1.
7. ✅ **Small routes and guards — done 2026-12-03.** B26's fan-out covers purchase methods only, B25 refuses retiring a provider with windows in force or upcoming, and B24's `GET super-admin/provider-names` and B17's `GET permissions/me` exist. `GET permissions` turns admin-only once the frontend has switched to `/me`.
8. ✅ **B30's items with no decision in them — done 2026-12-03,** with B9's two notes. The fee cache is dropped after the commit, Nobu's token is read under one key, the interval route is gone, and the seed, comments and docs say what the code does. The rest of B30 waits on Open decisions.
9. ✅ **B18 — done 2026-12-03.** `GET settlement/runs`, `/runs/stuck` and `/runs/:runId/batches`, and `batchId` on `GET settlement/settled`. The stuck view flags failed, retried, lease-expired and overdue runs. The shapes are a proposal until the frontend builds a screen.
10. 🔍 **B14 — built 2026-12-03, on `dev` (`636a870`), held for review.** A `'*'` run skips the methods with a policy of their own. Review it before `dev` is next merged to `main` (Open decisions question 3).

11. **B32, parts 1 and 3–6 — added 2026-12-06, P0.** Login throttling per email and IP, a constant-time unknown-email path, credentials from the body only, Swagger off in production, and `GET permissions` admin-only. None needs a decision. Part 2, revocable tokens, waits on Open decisions question 11.

**Items 1–10 are done, or built and waiting for review (B14); item 11 is open.** Everything else waits for an answer. The questions are in [Open decisions](#open-decisions), below.

**Any time, no code:** compare the frontend's commits after `f31f0d4` against the backend (see Progress). The 2026-12-06 pass found no drift, so the next one starts from a clean contract.

Each time a task lands, record it in `dashboard-migration.md` (§2 row status, and the D-number it closes), so the frontend's next comparison picks it up.

---

## Open decisions

**As of 2026-12-03.** Every open task appears here. B14 is built and waits only for its review (question 3). B30 is split item by item.

Part 1 is the questions to answer; part 2 is what is being built without an answer, in case anything there should change first.

**Part 1: questions to answer, most urgent first**

| # | Task | Who decides | The question |
|---|---|---|---|
| 1 | B10 item 1 and refresh-status, B31 | Backend dev | How does the dashboard reach the provider calls in `apps/transaction`? §1 rules out inter-service calls. The ways named so far: an internal endpoint or queue in `apps/transaction`; the provider clients moved into a library; or a request row that `apps/transaction` picks up itself. One answer unblocks all three |
| 2 | B31 | Backend dev | Which provider pays a withdrawal approved by `API`? The fee was charged at create from the merchant's routed provider, so paying through another changes the real cost |
| 3 | B14 | Backend dev | Review the fix before `dev` next reaches `main` (built 2026-12-03, `636a870` on `dev`): a `'*'` run skips methods with their own in-force policy. Keep it, or revert `636a870` and fan every mode out per method instead, as `FOLLOW_UPSTREAM` does? The diff is one method and one SQL line in `settlement.service.ts`, with its spec |
| 4 | Provider callbacks (B9 note) | Backend dev | Since `503a602`, the webhook services trust the callback body, and the IP allowlists are the only gate. Is that the intended design, or should the status re-read come back? Since item 8 (2026-12-03) their comments say what the code does now. Since 2026-12-03 resend-callback re-applies a logged callback with the same trust, so if the re-read comes back it should use it too |
| 5 | B16 | Backend dev | Until SBI and NOBU are finished, should `POST super-admin/provider` refuse to activate them? Today only the frontend's "not integrated yet" caution stops an admin routing merchants to a provider that can't carry the money. Since B24 the backend reports both as `integrated: false`, so a refusal would be one check against `PROVIDERS_NOT_YET_INTEGRATED` |
| 6 | B16 | The providers, through the backend dev | SBI: base URL, a live capture to check the signature, callback IPs, the `RC:31` reversal path. NOBU: its payin API |
| 7 | Merchant webhook URLs (B9 note) | Backend dev | Refuse private and link-local addresses at registration, `169.254.169.254` included? Both apps POST to whatever a merchant registers. A UAT setup that registers one would need an exception |
| 8 | Merchant notifications (B9 note) | Backend dev | They go out unsigned. When does Step 13 of `merchant-signature-implementation.md` resume? |
| 9 | B30: `totalFeeCut` | Backend dev | Go ahead and skip the MERCHANT row in `mapFeeDetails`? It changes the figure on every listing, to the frontend's own definition (nominal minus net nominal) |
| 10 | B30: credentials | Backend dev (an action, not a choice) | Have the MotionPay and Jatelindo credentials in git history since `7bd58d8` been rotated? |
| 11 | B11, B32 part 2 | Backend dev | A password change leaves issued tokens valid until they expire, because the JWT carries no password version. So do a Super Admin reset, a deleted account and a logout, for 12 hours (raised 2026-12-06, B32). How should a token be revoked: a `tokenVersion` on `User` signed into the token, or a Redis deny-list by `jti`? |
| 12 | B19, and B13 when it returns | Backend dev | Storage: MinIO, as Step 13 plans, and who provisions it? Does the reconciliation app (B20) take Step 14, the statement comparison? Step 14 also needs each upstream's export format |
| 13 | B22 | Backend dev | Add a retire for a policy row that hasn't taken effect yet, or document the procedure? Settlement windows have the same gap: since B25, a provider with an upcoming window can't be retired until that window has passed, because a window can be shortened but not removed |
| 14 | B27 | Backend dev | Refuse non-purchase methods on the policy POST, as the base-fee POST checks transaction types? B26 removed the noise from `'*'` policies; a policy that names a payout rail itself still logs it on every tick |
| 15 | B30: D10 | Backend dev | How to baseline migrations on the dev database, which has tables from `db push` but no migration history? |
| 16 | B30: callback principal | Backend dev | Give NOBU its own principal (e.g. `RESERVED_01`, id 6), instead of sharing `SYSTEM_05` with SBI? |
| 17 | B30: `DEV_PROVIDERS` | Backend dev | Every dev reseed activates SBI and NOBU. Intended? |
| 18 | B30: withdrawal fees | Backend dev, product | Agent and USDT withdrawals pay no fee since B6. Keep that, or add a fee model? |
| 19 | B30: registrar 0% shareholders | Product, with the frontend | Should the shareholder tab's even split skip the 0% rows from merchants agents registered before B3? |
| 20 | B20 | Product, with the frontend | Hide Reconciliation until its app exists (the frontend's W15)? |
| 21 | B21 | Product | May a merchant read its own settlement terms? If yes, a small read route |
| 22 | B23 | Product | May a merchant's shareholders be cleared to none? Today a batch that deletes them all is refused |
| 23 | B28 | Product | Build notifications, or remove the bell? |
| 24 | B29 | A partner | Its holiday rules, before `businessDaysOnly` can be built |
| 25 | B15 | Nobody; it waits for B16 | Only matters once a second QRIS provider can carry money |
| 26 | B30: `BASE_FEE_READ_ROLES` | The frontend | Drop MERCHANT once the merchant config page loads `fee/config` for admins only. Nothing to decide; listed so it isn't lost. **The frontend's T5 since 2026-12-06,** where it is the one open item with us waiting on it: `useProviders()` is still called unconditionally in `config-merchant-provider/index.tsx` |
| 27 | B18 | Backend dev, with the frontend | A `FAILED` run stays in the stuck view for good. A later `DONE` run of the same policy has already claimed what it left, so what should end its place there: hide it once such a run exists, an acknowledge or reset action, or nothing? The sweeper's message suggests a manual reset to `PENDING`, which today only SQL can do |

**Part 2: being built without an answer, unless one of these should change**

| Task | What will be built | Where it reaches |
|---|---|---|
| B12 (built 2026-12-02) | Refuse an adjustment that takes a bucket below zero, or that releases what a PENDING payout or withdrawal still holds in RESERVED. A move between buckets is two legs in one request. A second identical adjustment within a minute is a 409. MERCHANT, AGENT and INTERNAL holders, deleted ones included; any bucket, PENDING included; SUPER_ADMIN and ADMIN only; a reason is mandatory, evidence optional | `apps/dashboard` |
| B10, items 2 and 3 (built 2026-12-02) | Resolve a payout to SUCCESS or FAILED with a mandatory reason, only while it is PENDING and only with a reservation; no minimum age. The reason goes into `metadata.manualResolution`, since `TransactionAudit` has no column for it. The merchant is notified automatically, as the callback does. The payout movement builders moved to `libs/balance`; the payout callback's update is conditional on PENDING, and a callback contradicting a recorded final status is logged as a warning | `apps/dashboard`, `libs/balance`, `apps/transaction` |
| B14 (built 2026-12-03, `636a870` on `dev`) | The smaller option: a `'*'` run skips the merchant's methods with a policy in force at the run. Held for review (question 3) | `apps/settlement` |
| B26 (built 2026-12-03) | The `'*'` `FOLLOW_UPSTREAM` fan-out covers purchase methods only, from a hand list in `@app/microservice` (`PURCHASE_PAYMENT_METHOD_NAMES`), since settlement can't read `config.PaymentMethod` | `apps/settlement`, `libs/microservice` |
| B25 (built 2026-12-03) | Retiring a provider is refused while it has in-force or upcoming windows, in the same 422 as the base-fee refusal. An already-retired provider with a live window is told to re-activate, close and retire again | `apps/dashboard` |
| B24 (built 2026-12-03) | A route, `GET super-admin/provider-names`, rather than a `common/div` value. `INTERNAL` left out; `configured`, `active` and `integrated` per name; the not-integrated list next to the enum in `@app/microservice` | `apps/dashboard`, `libs/microservice` |
| B17 (built 2026-12-03) | `GET permissions/me` first, leaving out rows with no role. `GET permissions` becomes admin-only only after the frontend switches | `apps/dashboard` |
| B30: fee cache (built 2026-12-03) | Every row of a fee or shareholder batch, deletes included, drops its Redis entry after the commit, and none if the batch fails | `apps/dashboard`, read by `apps/config` |
| B30: Nobu token (built 2026-12-03) | Nobu's token is cached under `NOBU`, not `SBI` | `apps/transaction` |
| B8 (built 2026-12-03) | Settle queues a `SettlementRun` due now per selected merchant and payment method with a row due under its policy, `createdBy` the admin, and none when a PENDING run is waiting; it settles nothing itself. Each row is answered with its outcome, worked out with the engine's own policy lookup and functions | `apps/dashboard`, `apps/settlement` (policy functions only) |
| B9 resend-callback (built 2026-12-03) | Only for PENDING rows; the newest logged callback; the provider's own mapper; applied as the live callback, with the shared fee and ledger builders. A paid purchase with no fee configuration is refused (422), where the live path credits the gross. A payout's `paidAt` is when the callback arrived | `apps/dashboard`, `apps/transaction` (mappers split out), `apps/config` and `libs/microservice` (fee arithmetic moved), `libs/balance` (payin builder) |
| B18 (built 2026-12-03) | Admins only. `attention` as `FAILED`, `RETRIED`, `LEASE_EXPIRED` or `OVERDUE`, with the sweeper's own thresholds and the documented query's hour; the stuck view keeps `FAILED` runs. A batch's purchases through `batchId` on `settlement/settled`. Read from the replica | `apps/dashboard`, `apps/settlement` (constants only) |

---

# Hand-off to pg-backend: `fee/config` is an admin read now (B30, Open decision 26)

2026-12-08, from the dashboard frontend. Not committed on your side — this is the message, not a patch.

## The frontend's half is done

The merchant config page no longer asks for `GET fee/config` unless the caller is SUPER_ADMIN or ADMIN.

- `src/pages/config/config-merchant/config-merchant-provider/index.tsx` — the query is `useProviders({ options: { enabled: isAdmin } })`. Before, `useProviders()` was called unconditionally, which is the line your `BASE_FEE_READ_ROLES` comment and Open decision 26 both point at.
- The route's only other caller is the read-only Provider list (`src/pages/provider/index.tsx`), whose route is `roles: ["ADMIN"]`, so no MERCHANT or AGENT reaches it. Nothing else in the frontend calls `getBaseFee()`.
- A merchant loses nothing: `GET merchant/:merchantId/config` already returns every active base fee, configured for that merchant or not, so the fallback this call fed only ever fired before that answer arrived or when it was refused.
- Checked, not assumed: a Playwright spec signs in as a merchant, opens the page and asserts **zero** requests to `fee/config` (and that an admin's page still makes one, so the count means something). Reverting the one-line gate makes it fail.
- Our mock already refuses the route to MERCHANT and AGENT with your exact message, `Role 'X' is not permitted to access this resource`. That is deliberately ahead of your constant: dev is the stricter side, so a frontend regression fails locally instead of passing locally and 403ing in production.

## What you can drop

`BASE_FEE_READ_ROLES` no longer needs MERCHANT.

| File | What |
|---|---|
| `apps/dashboard/src/auth/auth.constant.ts:141` | Remove `ROLE.MERCHANT`. The doc comment above it explains why MERCHANT is there and says to drop it "once the frontend loads the list for admins only" — that is now true, so the whole paragraph goes with it. |
| `apps/dashboard/src/modules/config-fee/config-fee.controller.ts:19` | `/** See BASE_FEE_READ_ROLES for why MERCHANT is still on this list. */` has nothing left to explain. |
| `apps/uat-local/test/base-fee.spec.ts:267–276` | The comment in `it('is super admin only')` says `fee/config` "is open to SUPER_ADMIN, ADMIN and MERCHANT (BASE_FEE_READ_ROLES)". That becomes wrong. **Nothing fails** — the `it` only asserts the agent refusal — so please also add the merchant case: `feeConfigFindAll` is today called with `superAdmin` and `agentInternal` only, so there is no MERCHANT assertion on this route anywhere in UAT. |
| `docs/engine/new-task-backend.md:65`, `:234`, `:257`, `:1115` and `docs/engine/dashboard-migration.md:29` | All five describe the temporary state ("changed, temporary", "waits on the merchant config page", "One follow-up left"). |

## One wording fix while you are in those docs

Four of those lines call this "the frontend's T5". It is not, and was not: it was **T1** in our To-do list until today, and finishing it renumbered the list, so T5 now means "Withdrawal form: say that fees go on top". A number into a renumbered list quietly comes to mean a different task — we hit this twice and now have a script (`scripts/check-task-references.mjs`) that fails the build on it. Suggest naming it by description instead: *"the merchant config page loading `fee/config` for admins only (frontend, done 2026-12-08)"*.

## The half that is still open, and is yours

**Closing `fee/config` to MERCHANT does not stop a merchant reading every provider's base cost.** Our reviewer caught this and it checks out in your code:

- `GET merchant/:merchantId/config` is `@Roles(...DASHBOARD_ROLES)` + `assertCanReadMerchant` (`config-merchant.controller.ts:50`).
- `findAllConfigByMerchantId` (`config-merchant.service.ts:63`) returns a full `BaseFeeDto` per **every active base fee**, and that DTO carries `feeProviderFixed` and `feeProviderPercentage` (`config-fee/dto/base-fee.dto.ts:58–64`).
- So a MERCHANT reading its own record gets every provider's base cost — **and so does an AGENT, for any merchant it holds a share in** (`visibleMerchantIds`, `caller-scope.service.ts:135`).

The agent case is live, not theoretical: our `/merchant` route is open to AGENT and the Merchant Detail page calls this same route (`src/pages/merchant/merchant-detail/index.tsx:38`). Nothing is on screen for either role — the Config Provider tab hides both columns from a non-admin and Merchant Detail never shows them — but the numbers are in the response body.

Your own UAT states the intent we are falling short of. `base-fee.spec.ts:272` refuses an agent on `fee/config` because *"an agent must not see the provider rates behind the fees it earns a share of"*. `merchant/:merchantId/config` hands it exactly those rates.

**Open question for you:** omit or null `feeProviderFixed` and `feeProviderPercentage` for a caller who is not SUPER_ADMIN or ADMIN on that route? A query filter cannot do it — `BaseFeeDto`'s own class doc tabulates how each endpoint's filter changes what `isActive` and `deletedAt` can hold, but this is the one field group whose audience depends on the caller's role rather than on the rows selected. It is the same decision as B30 and Open decision 26, one route further on.

We have it as **W19** in `new-task.md`, under Waiting, with no frontend work attached: we already hide the columns and read neither field as a non-admin, so whenever you drop them nothing on our side changes.

---

## Appendix A — every frontend call against the backend

Generated from `src/api/*.ts` (frontend) and `apps/dashboard/src/**/*.controller.ts` (backend) at the commits above. The `@Roles` column was regenerated from the code on 2026-11-30, after B1–B3. The handler locations, roles and statuses were regenerated again after B4–B7, the same day, and the five `user/*` rows after B11, on 2026-12-01. The settlement and purchase/disbursement rows were regenerated after B8–B9, the same day, and the `permissions` and `super-admin/*` handler lines after item 7, on 2026-12-03, the `merchant/*` config lines after item 8, the `settlement/*` lines after B18, and the settlement and purchase/disbursement rows again after B8–B9 were restored, all the same day. Re-verified against frontend `f31f0d4` (2026-12-06): 75 calls now, the 9 that had no caller included, with the same handlers and statuses. The frontend-caller column was regenerated from `src/api/*.api.ts` the same day, so its line numbers are current. It names the role list the handler or its controller declares (a handler's own list wins); the lists' members are in B2's table and `auth/auth.constant.ts`. Before B1–B3, every route below except `super-admin/*`, the two registrations and settlement-policy was open to any logged-in user. Excluded: the frontend's own mock, thirteen calls (`home/line`, `home/pie`, `notifications`, see B28, and the ten in `src/api/system.api.faker.ts` for the template's demo pages, which the frontend plans to delete) and the external region API (`emsifa.com/api-wilayah-indonesia`, called from the browser).

| # | Method | Path | Frontend caller | Backend handler | `@Roles` (2026-11-30) | Status |
|---|---|---|---|---|---|---|
| 1 | GET | `agent-detail` | `src/api/agent.api.ts:7` | `findAll` (`modules/agent-detail/agent-detail.controller.ts:38`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 2 | GET | `agent-detail/:id` | `src/api/agent.api.ts:11` | `findOne` (`modules/agent-detail/agent-detail.controller.ts:70`) | `AGENT_READ_ROLES` | ✅ Exists |
| 3 | GET | `agent-detail/dropdown` | `src/api/agent.api.ts:23` | `findAllNames` (`modules/agent-detail/agent-detail.controller.ts:58`) | `DASHBOARD_ROLES` | ✅ Exists |
| 4 | PATCH | `agent-detail/update/:id` | `src/api/agent.api.ts:45` | `update` (`modules/agent-detail/agent-detail.controller.ts:83`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 5 | GET | `agent/:id/merchants` | `src/api/agent.api.ts:17` | `findMerchantsByAgentId` (`modules/config-agent/config-agent.controller.ts:25`) | `AGENT_READ_ROLES` | ✅ Exists |
| 6 | POST | `auth-info` | `src/api/auth.api.ts:17` | `authInfo` (`auth/auth.controller.ts:36`) | none (exempt) | ✅ Exists |
| 7 | GET | `balance/adjustment` | `src/api/balance.api.ts:46` | `findAdjustments` (`modules/balance/balance.controller.ts:113`) | `BALANCE_ADJUSTMENT_ROLES` | ✅ Exists (B12). Called since 2026-12-06: the Balance Adjustment history |
| 8 | POST | `balance/adjustment` | `src/api/balance.api.ts:36` | `createAdjustment` (`modules/balance/balance.controller.ts:98`) | `BALANCE_ADJUSTMENT_ROLES` | ✅ Exists (B12). Called since 2026-12-06: Balance Adjustment. Shapes confirmed against the frontend's types the same day |
| 9 | GET | `balance/agent/:id` | `src/api/balance.api.ts:23` | `agentBalance` (`modules/balance/balance.controller.ts:140`) | `AGENT_READ_ROLES` | ✅ Exists |
| 10 | GET | `balance/aggregate/agent` | `src/api/balance.api.ts:19` | `aggregateAgent` (`modules/balance/balance.controller.ts:81`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 11 | GET | `balance/aggregate/internal` | `src/api/balance.api.ts:15` | `aggregateInternal` (`modules/balance/balance.controller.ts:63`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 12 | GET | `balance/aggregate/merchant` | `src/api/balance.api.ts:27` | `aggregateMerchant` (`modules/balance/balance.controller.ts:72`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 13 | GET | `balance/merchant/:id` | `src/api/balance.api.ts:31` | `merchantBalance` (`modules/balance/balance.controller.ts:126`) | `DASHBOARD_ROLES` | ✅ Exists |
| 14 | GET | `common/div` | `src/api/config-common.api.ts:6` | `findManyByDiv` (`modules/config-common/config-common.controller.ts:21`) | `DASHBOARD_ROLES` | ✅ Exists |
| 15 | GET | `fee/config` | `src/api/provider.api.ts:6` | `findAllConfig` (`modules/config-fee/config-fee.controller.ts:20`) | `BASE_FEE_READ_ROLES` | ✅ Exists |
| 16 | POST | `login` | `src/api/auth.api.ts:7` | `login` (`auth/auth.controller.ts:26`) | public (`@PublicApi()`) | ✅ Exists |
| 17 | GET | `merchant-detail` | `src/api/merchant.api.ts:14` | `findAll` (`modules/merchant-detail/merchant-detail.controller.ts:47`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 18 | GET | `merchant-detail/:id` | `src/api/merchant.api.ts:22` | `findOne` (`modules/merchant-detail/merchant-detail.controller.ts:76`) | `DASHBOARD_ROLES` | ✅ Exists |
| 19 | GET | `merchant-detail/dropdown` | `src/api/merchant.api.ts:28` | `findAllNames` (`modules/merchant-detail/merchant-detail.controller.ts:66`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 20 | PATCH | `merchant-detail/update/:id` | `src/api/merchant.api.ts:62` | `update` (`modules/merchant-detail/merchant-detail.controller.ts:89`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 21 | PUT | `merchant-signature/allowed-ips` | `src/api/merchant-signature.api.ts:28` | `updateAllowedIps` (`modules/merchant-signature/merchant-signature.controller.ts:71`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 22 | GET | `merchant-signature/generate-secret-key` | `src/api/merchant-signature.api.ts:7` | `generateSharedSecretKey` (`modules/merchant-signature/merchant-signature.controller.ts:32`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 23 | POST | `merchant-signature/register-webhook-url` | `src/api/merchant-signature.api.ts:13` | `registerWebhookUrl` (`modules/merchant-signature/merchant-signature.controller.ts:44`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 24 | GET | `merchant-signature/status` | `src/api/merchant-signature.api.ts:21` | `status` (`modules/merchant-signature/merchant-signature.controller.ts:90`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 25 | POST | `merchant/:id/agent-shareholder` | `src/api/config-merchant.api.ts:27` | `upsertAgentShareholder` (`modules/config-merchant/config-merchant.controller.ts:77`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 26 | GET | `merchant/:id/config` | `src/api/config-merchant.api.ts:6` | `findAllConfigByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:50`) | `DASHBOARD_ROLES` | ✅ Exists |
| 27 | POST | `merchant/:id/provider` | `src/api/config-merchant.api.ts:17` | `upsertProvider` (`modules/config-merchant/config-merchant.controller.ts:63`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 28 | GET | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:7` | `findAllSettlementPolicyByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:113`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 29 | POST | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:20` | `upsertSettlementPolicy` (`modules/config-merchant/config-merchant.controller.ts:91`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 30 | GET | `permissions` | `src/api/permission.api.ts:6` | `findAll` (`modules/permission/permission.controller.ts:31`) | `DASHBOARD_ROLES` | ✅ Exists (B17) |
| 31 | GET | `permissions/:id` | `src/api/permission.api.ts:12` | `findOne` (`modules/permission/permission.controller.ts:59`) | `DASHBOARD_ROLES` | ✅ Exists |
| 32 | GET | `permissions/me` | `src/api/auth.api.ts:12` | `findMine` (`modules/permission/permission.controller.ts:46`) | `DASHBOARD_ROLES` | ✅ Exists (B17). Called since 2026-12-04 by the ability store, which is why `permissions` and `/:id` can turn admin-only (B32 part 6) |
| 33 | GET | `reconciliation/calculate` | `src/api/reconciliation.api.ts:42` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 34 | POST | `reconciliation/file-upload/csv` | `src/api/reconciliation.api.ts:53` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 35 | GET | `reconciliation/recon` | `src/api/reconciliation.api.ts:14` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 36 | GET | `reconciliation/unrecon` | `src/api/reconciliation.api.ts:28` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 37 | GET | `settlement/runs` | `src/api/settlement.api.ts:61` | `findAllRuns` (`modules/settlement/settlement.controller.ts:70`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: the Runs tab |
| 38 | GET | `settlement/runs/:runId/batches` | `src/api/settlement.api.ts:74` | `findBatchesByRun` (`modules/settlement/settlement.controller.ts:105`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: a run's batches drawer |
| 39 | GET | `settlement/runs/stuck` | `src/api/settlement.api.ts:69` | `findStuckRuns` (`modules/settlement/settlement.controller.ts:88`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: the Stuck runs tab and its count |
| 40 | POST | `settlement/settle` | `src/api/settlement.api.ts:78` | `settle` (`modules/settlement/settlement.controller.ts:121`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B8, 2026-12-03). Removed 2026-12-01, restored |
| 41 | GET | `settlement/settled` | `src/api/settlement.api.ts:43` | `findAllSettled` (`modules/settlement/settlement.controller.ts:48`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 42 | GET | `settlement/unsettled` | `src/api/settlement.api.ts:21` | `findAllUnsettled` (`modules/settlement/settlement.controller.ts:59`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 43 | GET | `super-admin/base-fee` | `src/api/super-admin.api.ts:48` | `findAllBaseFee` (`super-admin/super-admin.controller.ts:60`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 44 | POST | `super-admin/base-fee` | `src/api/super-admin.api.ts:53` | `upsertBaseFee` (`super-admin/super-admin.controller.ts:49`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 45 | GET | `super-admin/provider` | `src/api/super-admin.api.ts:28` | `findAllProvider` (`super-admin/super-admin.controller.ts:113`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 46 | POST | `super-admin/provider` | `src/api/super-admin.api.ts:38` | `upsertProvider` (`super-admin/super-admin.controller.ts:72`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 47 | GET | `super-admin/provider-names` | `src/api/super-admin.api.ts:33` | `findAllProviderName` (`super-admin/super-admin.controller.ts:126`) | `ROLE.SUPER_ADMIN` | ✅ Exists (B24). Called since 2026-12-04 by Activate New Provider, which dropped its two hand-kept lists |
| 48 | POST | `super-admin/provider/retire` | `src/api/super-admin.api.ts:43` | `retireProvider` (`super-admin/super-admin.controller.ts:91`) | `ROLE.SUPER_ADMIN` | ✅ Exists; refused while a window is in force or upcoming (B25) |
| 49 | POST | `super-admin/register-admin` | `src/api/super-admin.api.ts:23` | `registerAdmin` (`super-admin/super-admin.controller.ts:33`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 50 | POST | `super-admin/reset-password` | `src/api/super-admin.api.ts:18` | `resetPassword` (`super-admin/super-admin.controller.ts:41`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 51 | GET | `super-admin/settlement-window` | `src/api/super-admin.api.ts:58` | `findAllSettlementWindow` (`super-admin/super-admin.controller.ts:158`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 52 | POST | `super-admin/settlement-window` | `src/api/super-admin.api.ts:63` | `upsertSettlementWindow` (`super-admin/super-admin.controller.ts:140`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 53 | GET | `transactions/disbursement` | `src/api/transaction-disbursement.api.ts:22` | `findAll` (`modules/disbursement/disbursement.controller.ts:44`) | `DASHBOARD_ROLES` | ✅ Exists |
| 54 | POST | `transactions/disbursement/notify-merchant` | `src/api/transaction-disbursement.api.ts:40` | `notifyMerchant` (`modules/disbursement/disbursement.controller.ts:115`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9) |
| 55 | POST | `transactions/disbursement/refresh-status` | `src/api/transaction-disbursement.api.ts:34` | `refreshStatus` (`modules/disbursement/disbursement.controller.ts:97`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 422 `NOT_IMPLEMENTED` until B10 |
| 56 | POST | `transactions/disbursement/resend-callback` | `src/api/transaction-disbursement.api.ts:28` | `resendCallback` (`modules/disbursement/disbursement.controller.ts:69`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9, 2026-12-03). Removed 2026-12-01, restored |
| 57 | POST | `transactions/disbursement/resolve` | `src/api/transaction-disbursement.api.ts:54` | `resolve` (`modules/disbursement/disbursement.controller.ts:156`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B10). Called since 2026-12-06: Resolve on PENDING payouts |
| 58 | GET | `transactions/disbursement/stuck` | `src/api/transaction-disbursement.api.ts:47` | `findStuck` (`modules/disbursement/disbursement.controller.ts:138`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B10). Called since 2026-12-06: the Stuck tab. Shapes confirmed against the frontend's types the same day |
| 59 | GET | `transactions/purchase` | `src/api/transaction-purchase.api.ts:14` | `findAll` (`modules/purchase/purchase.controller.ts:40`) | `DASHBOARD_ROLES` | ✅ Exists |
| 60 | POST | `transactions/purchase/notify-merchant` | `src/api/transaction-purchase.api.ts:32` | `notifyMerchant` (`modules/purchase/purchase.controller.ts:113`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9) |
| 61 | POST | `transactions/purchase/refresh-status` | `src/api/transaction-purchase.api.ts:26` | `refreshStatus` (`modules/purchase/purchase.controller.ts:96`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 422 `NOT_IMPLEMENTED` until B10 |
| 62 | POST | `transactions/purchase/resend-callback` | `src/api/transaction-purchase.api.ts:20` | `resendCallback` (`modules/purchase/purchase.controller.ts:64`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9, 2026-12-03). Removed 2026-12-01, restored |
| 63 | GET | `transactions/topup` | `src/api/transaction-top-up.api.ts:32` | `findAll` (`modules/topup/topup.controller.ts:37`) | `DASHBOARD_ROLES` | ✅ Exists |
| 64 | POST | `transactions/topup` | `src/api/transaction-top-up.api.ts:6` | `create` (`modules/topup/topup.controller.ts:58`) | `TOPUP_REQUESTER_ROLES` | ✅ Exists (B4) |
| 65 | POST | `transactions/topup/approve` | `src/api/transaction-top-up.api.ts:12` | `approve` (`modules/topup/topup.controller.ts:73`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B5) |
| 66 | POST | `transactions/topup/reject` | `src/api/transaction-top-up.api.ts:18` | `reject` (`modules/topup/topup.controller.ts:87`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B5) |
| 67 | GET | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:32` | `findAll` (`modules/withdraw/withdraw.controller.ts:40`) | `DASHBOARD_ROLES` | ✅ Exists |
| 68 | POST | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:6` | `create` (`modules/withdraw/withdraw.controller.ts:62`) | `WITHDRAW_REQUESTER_ROLES` | ✅ Exists (B6) |
| 69 | POST | `transactions/withdraw/approve` | `src/api/transaction-withdrawal.api.ts:12` | `approve` (`modules/withdraw/withdraw.controller.ts:81`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists, `MANUAL` only; `API` is B31 |
| 70 | POST | `transactions/withdraw/reject` | `src/api/transaction-withdrawal.api.ts:18` | `reject` (`modules/withdraw/withdraw.controller.ts:95`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B7) |
| 71 | POST | `user/admin/register-agent` | `src/api/agent.api.ts:29` | `registerAgent` (`modules/user/user.controller.ts:94`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 72 | POST | `user/admin/register-merchant` | `src/api/merchant.api.ts:34` | `registerMerchant` (`modules/user/user.controller.ts:81`) | `MERCHANT_REGISTRAR_ROLES` | ✅ Exists (B3) |
| 73 | POST | `user/change-password` | `src/api/user.api.ts:11` | `changePassword` (`modules/user/user.controller.ts:66`) | `DASHBOARD_ROLES` | ✅ Exists (B11) |
| 74 | GET | `user/profile` | `src/api/user.api.ts:6` | `profile` (`modules/user/user.controller.ts:36`) | `DASHBOARD_ROLES` | ✅ Exists |
| 75 | PATCH | `user/profile` | `src/api/user.api.ts:15` | `updateProfile` (`modules/user/user.controller.ts:49`) | `DASHBOARD_ROLES` | ✅ Exists (B11) |

**Backend route nothing calls: none, since 2026-12-06.** The nine that had none are rows 7 and 8 (B12), 57 and 58 (B10), 37, 38 and 39 (B18), 32 (B17) and 47 (B24): the frontend switched to B17's and B24's routes on 2026-12-04 and built B12's, B10's and B18's screens on 2026-12-06. `GET merchant/:merchantId/interval`, the leftover, was removed in B30 (2026-12-03). `GET app` and `GET health` are infrastructure, and `POST login` and `POST auth-info` carry no role list by design.

Backend handler paths are relative to `apps/dashboard/src/`.
