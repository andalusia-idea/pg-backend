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
- **Drop MERCHANT from `BASE_FEE_READ_ROLES`** (`auth/auth.constant.ts`). It was kept only so the frontend's merchant config page wouldn't 403, and **that reason went on 2026-12-08:** the page now loads `fee/config` for admins only (`useProviders({ options: { enabled: isAdmin } })` in `config-merchant-provider/index.tsx`). Until we drop it, a merchant can still read every provider's base rates. Note that dropping it does **not** close the hole on its own — `GET merchant/:merchantId/config` hands the same `feeProvider*` figures to a MERCHANT for itself and to an AGENT for its merchants; see the hand-off note in this folder.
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
