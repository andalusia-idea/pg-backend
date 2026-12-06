# Dashboard App — Migration Plan

**Branch**: `dashboard` · **Status**: in progress · **Scope**: port every endpoint the PG-Dashboard frontend actually calls into `apps/dashboard`, keeping the legacy style (Express, class-validator, class-transformer) rather than refactoring to the Fastify/TypeBox stack used by the transactional apps.

Source of truth for "what to migrate" is the frontend's own API client layer at `C:\Users\USER\Documents\programming_folder\web dev\PG-Dashboard\src\api\*.api.ts` — if the frontend doesn't call it, it isn't in scope.

---

## Update — 2026-12-06 full comparison (frontend side)

Backend `d41fb0a` (`dev`) against frontend `f31f0d4`, the frontend's 21 commits since `c570928` included. Both sides were re-listed from the code rather than from the previous pass: every route in `apps/dashboard/src/**/*.controller.ts` with its `@Roles()` list, and every call in `src/api/*.api.ts`.

**The contract has not moved.**

| | Count | |
|---|---|---|
| Callable dashboard routes | 71 | Plus `GET app` and `GET health`, infrastructure |
| Frontend calls | 79 | 75 to us, 4 to the external region API (`emsifa.com`), called from the browser |
| ✅ Matched and working | 69 | |
| 🟡 Matched, not built | 2 | `refresh-status` on purchases and payouts: 422 until B10 item 1 |
| ❌ No route | 4 | Reconciliation (D5, B20) |
| **Backend routes with no caller** | **0** | Was 9. First time it has been zero |

**What changed since 2026-12-03, all on the frontend:**

- **The nine routes that had no caller have one.** The frontend switched to `GET permissions/me` (B17) and `GET super-admin/provider-names` (B24) on 2026-12-04, and built the screens for `balance/adjustment` (B12), `transactions/disbursement/{stuck,resolve}` (B10) and `settlement/runs{,/stuck,/:runId/batches}` (B18) on 2026-12-06.
- **Three contracts stop being proposals.** B12's, B10's and B18's shapes were written without a screen to check them against, and this doc said so. The frontend has now compared `balance-adjustment.dto.ts`, `resolve-disbursement.dto.ts` and `settlement-run.dto.ts` field by field against its own types — `SettlementRunDto`'s 18 fields and `SettlementBatchDto`'s 9 among them — and every field matches, `olderThanHours`'s 1-to-8760 range and `entryId`-as-string included. They are in use now, so changing them is a breaking change.
- **Six notes we left for the frontend are discharged:** B7's "disable Approve via API on every row", B11's 16-character minimum, B13's `String(values.receiptImage)`, B17's item 1, B24's two hand-kept provider lists, and B32's security headers. `new-task-backend.md` records each against its task.
- **One is still open:** B30's `BASE_FEE_READ_ROLES` waits on the merchant config page loading `fee/config` for admins only. `useProviders()` is still called unconditionally in `config-merchant-provider/index.tsx`, so a MERCHANT can still read every provider's base rates. It is the frontend's T5 and our Open decisions question 26.
- **D8's frontend half is done,** which unblocks our half: make `GET permissions` and `/:id` admin-only. Nothing calls either one — `fetchPermissionAll()` and `fetchPermissionById()` still have no caller at `f31f0d4`. It is also B32's part 6.
- **D37's frontend half is done:** security headers shipped on 2026-12-06, the same day this task was written. What the frontend still owes on B32 is one call, `POST logout`, once our part 2 gives it something to call.

**Nothing is asked of us by the frontend's own new work:** an AI workflow with Playwright browser tests, a fresh-eyes reviewer and commit guards (`f31f0d4`), and the 2026-12-04/05/06 bug fixes in its tracker (confirm dialogs and double-click guards on money actions, request-driven loading, Bulk Settlement, `page`/`size` on the settlement lists, one toast per error, no secrets in the console, and a login form that no longer refuses valid passwords).

**Its tracker was rewritten from this pass** and re-sorted by status: To do now (T1–T16), Ready to build (empty), Partly done (P1–P6), Done, then Waiting (W1–W18) and backend facts. Our old references to "its To do #N" and "its Optional X" are stale; the new labels are in `new-task.md`.

---

## Update — 2026-12-06 security check of login and sessions (frontend side)

The frontend removed its login form's password pattern on 2026-12-06: it capped passwords at 16 characters, though SUPER_ADMIN and ADMIN need at least 16 (B11), and refused `=`, which the frontend's own generator uses. That raised the question whether anything else stood between a caller and the database, so the login path was read end to end on `dev` (`2baea7a`). Browser checks never protect the API: anyone can post to `/login` directly.

**Sound, nothing to do:**
- **SQL injection:** `AuthService.validateUser` reads the user through Prisma, which binds values as parameters. No app code builds raw SQL; the only `$queryRawUnsafe` is Terminus's fixed `SELECT 1`.
- **Query-operator injection:** `passport-local`'s `lookup` returns `null` for an object or array, so `{"email": {"contains": "a"}}` is a 400 "Missing credentials" and never reaches Prisma.
- **Passwords:** argon2 verifies any string safely, and the body is capped at 100 KB.
- **Answers and logs:** a wrong email and a wrong password both answer "Invalid email or password"; unknown errors answer a generic 500 (`AllExceptionsFilter`); `secretEquals` compares the provisioning password in constant time; `pino-http` logs method and URL only, and production redacts `authorization`.

**Gaps, now D37 and B32:**

| # | Gap | Where |
|---|---|---|
| 1 | No per-account login limit. The ingress caps 20 requests a second per IP (`throttler.md` §2): about 72,000 guesses an hour from one IP, and each one on a real email costs an argon2 run | `POST login` |
| 2 | Tokens can't be revoked: 12 hours, and `JwtStrategy.validate` doesn't read the user, so a deleted account, a changed or reset password, and a logout leave it working | `auth/strategy/jwt.strategy.ts` |
| 3 | An unknown email answers at once, a known one after argon2: the timing reveals which emails have accounts | `AuthService.validateUser` |
| 4 | `passport-local` also reads credentials from `req.query`, and URLs are logged; a non-string `email` reaches Prisma and answers 500 (D7) | `auth/strategy/local.strategy.ts` |
| 5 | Swagger is public in production at `/swag-rwz` | `main.ts` |
| 6 | `GET permissions` and `/:id` are still open to every role. Unblocked: the frontend calls `permissions/me` since 2026-12-04 (D8) | `permission.controller.ts` |

**The frontend's share was security headers in its `nginx.conf`, and it shipped them the same day** (`47f989f`): a Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a Referrer-Policy and HSTS on every response, from an `nginx-security-headers.conf` both `location` blocks `include`, checked against real nginx serving a build. The token sits in `localStorage`, so that CSP is its guard against XSS until gap 2 is closed. It found no XSS sink: no `dangerouslySetInnerHTML`, and the only `innerHTML` writes a fixed loading animation. **What it still owes is one call,** `POST logout`, once gap 2 gives it something to call.

---

## Update — 2026-12-03 backend (fifth change): Settle and Resend Callback are built (B8, B9 restored)

**A correction first.** The 2026-12-01 (B8, B9) block removed Settle (row 48) and both Resend Callbacks (rows 42, 45). Nobody asked the frontend about that removal, and it was wrong: the frontend wants both actions. They are back, and this time they are built. What each one means was decided now:
- **Settle:** "settle the selected rows' merchants now, under their policies";
- **Resend Callback:** for purchases and payouts, for every provider whose callback the system reads.

Notify Merchant (rows 44, 47) and Refresh Status (rows 43, 46) are unchanged: Notify Merchant is real, and Refresh Status answers 422 until B10.

| Row | Route | Answers now |
|---|---|---|
| 48 | `POST settlement/settle` | Queues a settlement run for each merchant and payment method among the selected rows that has a row due under its policy. Each selected row is answered with what will happen to it |
| 42 | `POST transactions/purchase/resend-callback` | Re-applies the provider's last logged callback to a PENDING purchase |
| 45 | `POST transactions/disbursement/resend-callback` | Re-applies the provider's last logged callback to a PENDING payout |

All three are `TRANSACTION_OPERATOR_ROLES` (SUPER_ADMIN, ADMIN). The request bodies are the ones the frontend already sends.

### Settle (row 48)

**Body:** `{ "ids": ["101", "102"] }`, the selected rows' `id`, as `unsettled-table.tsx` sends them.
- Strings or numbers are both accepted.
- 1 to 500 ids, each a whole number from 1 up. Anything else is a 422 `VALIDATION_FAILED` on `ids`.
- A repeated id is answered once.

**What it does:**
1. **It groups the selected rows by merchant and payment method.**
2. **It works out, for each group, what the settlement engine will do now.** It uses the engine's own lookups and functions:
   - the most specific policy in force, the method's own before the merchant's `'*'`;
   - for `FOLLOW_UPSTREAM`, the method's one upstream window;
   - `settlementCutoff` and `settlementReleaseAt` from `apps/settlement/src/policy`.
3. **For each group with a row that is due, it adds a `SettlementRun`:**
   - due now, for that merchant and method;
   - `createdBy` is the admin, which is what that column was made for.

   If a PENDING run for that merchant and method is already waiting, it adds none and reports that one instead.
4. **`apps/settlement`'s runner claims the run within about 2 minutes.** The run then settles as any run does: the claim, the batches, and PENDING → AVAILABLE in the same transaction. B18's run history shows it.

**It moves no money itself, and the policy still decides.** A row its policy doesn't release yet stays unsettled, whoever asks. Settling it early is exactly what the settlement design exists to prevent. Each selected row comes back with one of these outcomes:

| `outcome` | Meaning | `releaseAt`, `detail` |
|---|---|---|
| `DUE` | Due under its policy. Its run settles it within about 2 minutes | null, null |
| `NOT_DUE_YET` | Not released yet. No run settles it sooner | When its policy releases it; "Not due yet under merchant 27's FIXED_DELAY policy" |
| `ALREADY_SETTLED` | An earlier run settled it | null, null |
| `NOT_SETTLEABLE` | Settlement can't take it, and `detail` says why: not SUCCESS, no payment time, no fee breakdown, no policy in force, a business-days-only policy, or no single upstream window for `FOLLOW_UPSTREAM` | null, the reason |
| `NOT_FOUND` | No such purchase | null, "No purchase 999" |

**A run settles everything due for its merchant and method,** not only the selected rows. That is how the engine works: it settles by merchant, method and cutoff, never row by row. The row outcomes still describe the selected rows exactly.

**Response:**
```json
{
  "statusCode": 201,
  "status": "CREATED",
  "message": "2 purchases will settle within about 2 minutes (2 runs queued). 1 not due yet under its policy. 1 can't be settled.",
  "data": {
    "runs": [
      { "runId": 500, "merchantId": 27, "paymentMethodName": "QRIS", "alreadyQueued": false }
    ],
    "purchases": [
      { "id": 101, "outcome": "DUE", "releaseAt": null, "detail": null },
      { "id": 102, "outcome": "NOT_DUE_YET", "releaseAt": "2026-12-05T10:00:00+07:00", "detail": "Not due yet under merchant 27's FIXED_DELAY policy" }
    ]
  }
}
```
- `purchases` is in the order the ids were sent.
- `statusCode` is 201 when it queued a run, and 200 when it queued none: nothing was due, or a run was already waiting.
- The message is written to be shown as a toast as it is.
- When nothing is due it says "Nothing is due to settle, so no run was queued." and adds the counts.

**When it helps:** a row that was due at an earlier boundary but missed that boundary's run. For example, its fee breakdown or its policy was fixed afterwards, or the run failed. Without Settle such a row waits for the next boundary, which is a day away on a daily policy. A normal row needs nothing: the boundary's run settles it.

**Two rules worth knowing:**
- **A RUNNING run doesn't count as waiting.** It took its cutoff when it started, and may not reach a row that only just became due.
- **The run is per method,** so it uses the method's own policy when there is one, and the merchant's `'*'` policy otherwise. That agrees with B14, under which a `'*'` run leaves alone a method that has its own policy.

**What 2026-12-01's reasons still say:** a hand-started run changes nothing for a row that isn't due. That is still true. It is why Settle answers `NOT_DUE_YET` with the release time instead of pretending.

### Resend Callback (rows 42, 45)

**Body:** unchanged, `{ "purchaseId": "42" }` or `{ "disbursementId": "42" }`, the same rules as Notify Merchant.

**What it's for:** the provider's final callback arrived and was logged, but applying it failed, for example on a database or ledger error. The provider's retries then didn't land either. The row is still PENDING though the provider has said it is final.

**What it does:**
1. It reads the provider's newest callback for the transaction: the latest `WebhookLog` row that `apps/transaction` matched to it.
2. It maps that callback with the provider's own mapper, the same code `apps/transaction` runs on a live callback.
3. It applies the result as the live callback would have.

| Transaction | Providers | Mapper |
|---|---|---|
| Purchase | MotionPay QRIS | `mapMotionPayQrisCallback` |
| Payout, `TRANSFERBANK` | MotionPay Transfer, Jatelindo | `mapMotionPayTransferCallback`, `mapJatelindoTransferCallback` |
| Payout, e-wallet | MotionPay Biller, SBI | `mapMotionPayBillerCallback`, `mapSbiCallback` |

NOBU has no callback route, so a NOBU row gets a 422 `CALLBACK_NOT_REPLAYABLE`. MotionPay's rail follows the payout's payment method, the same rule that sent the payout: `TRANSFERBANK` uses Transfer, anything else uses Biller.

**A purchase, as the live callback applies it:**
- **SUCCESS:**
  - the status and the provider's payment time;
  - the fee split from `apps/config`'s tables, by `calculatePurchaseFee`, which `apps/config` itself now uses;
  - the fee rows, by `purchaseFeeDetailRows`;
  - `PAYIN_CAPTURED` to PENDING, by `buildPayinCaptured`;
  - then the merchant's payin notification.
- **FAILED, EXPIRED, CANCELLED:** the status only, with no payment time, no fees and no notification.

**A payout:**
- the status and the provider's reference;
- on SUCCESS, `paidAt` = when the callback arrived (`WebhookLog.receivedAt`), the moment the live path would have stamped;
- the reservation consumed (with the fees credited) or returned, by the same code as B10's resolve and the shared `libs/balance` builders;
- then the merchant's payout notification, whatever the outcome.

**Recorded:**
- a `TransactionAudit` row with `source` `admin:resend-callback` and `createdBy` the admin;
- in `metadata`, the provider's callback under its usual key, and `callbackReplay: { webhookLogId, receivedAt, replayedBy, replayedAt }`;
- the fee rows and ledger entries carry the admin as `createdBy`.

**Exactly once.** The write is conditional on PENDING, as the live callbacks' writes are. So a replay and a late live callback can't both land. Whichever comes first wins, and the other changes nothing: the live callback answers "already terminal", and a second resend answers 409.

**Answers:**

| Status | Code | When |
|---|---|---|
| 200 | — | Applied. "Purchase 42 set to SUCCESS from the provider's callback. The merchant was notified." or "…was not notified: {why}" |
| 404 | `NOT_FOUND` | No such transaction |
| 409 | `CONFLICT` | The row isn't PENDING, so there is nothing to re-apply. The message names its status |
| 422 | `NO_STORED_CALLBACK` | No callback was ever logged for it. Refresh Status is the action for that, once B10 builds it |
| 422 | `CALLBACK_NOT_REPLAYABLE` | The stored callback isn't in the provider's shape, names another transaction, or comes from a provider with no callback |
| 422 | `CALLBACK_NOT_FINAL` | The provider's last word wasn't final: PENDING, or a "need check" answer such as Jatelindo's `E18` or SBI's `RC:08` |
| 422 | `FEE_NOT_CONFIGURED` | A paid purchase whose merchant has no fee configuration. Configure it and resend |

**Response `data`:** `{ purchase | disbursement, callback: { webhookLogId, receivedAt, status }, merchantNotification: { delivered, detail } }`.
- The row is the listing's shape.
- `merchantNotification` is null for a purchase that wasn't paid, which notifies nobody.
- A failed notification never undoes the replay.

**One deliberate difference from the live path:** a paid purchase with no fee configuration.
- **The live path** records the payment anyway and credits the merchant the gross, with no fee rows. Refusing to record money that moved would be worse.
- **The replay** refuses with 422 `FEE_NOT_CONFIGURED`. An admin is there to fix the configuration first, and settlement never takes a purchase without fee rows.

**What 2026-12-01's reasons said, answered:**
- **"The stored callback was never verified."** True, and the replay trusts it exactly as much as the live path did when it arrived:
  - it passed the provider's origin allowlist and schema then, and is checked against the schema again now;
  - since `503a602` the live path re-reads nothing from the provider either (Open decisions question 4 in `new-task-backend.md`);
  - if the status re-read comes back, Resend Callback should use it too.
- **"A row that is already final ignores it."** Resend applies only to PENDING rows, the one case it exists for.
- **"Refresh status is the real version."** They differ:
  - Refresh Status asks the provider now;
  - Resend Callback re-applies what the provider already said.

  Both stay. Refresh Status is still B10.

### What changed outside the dashboard

So that a replay is the live callback rather than a copy of it, three pieces are now shared:
- **`libs/microservice/src/purchase-fee.ts`, new:**
  - `calculatePurchaseFee`, `apps/config`'s purchase fee arithmetic moved as it was;
  - `purchaseFeeDetailRows`, the rows `apps/transaction` wrote inline.

  `apps/config`'s `PurchaseFeeService` now only looks the configuration up, through its Redis cache, and calls it. `apps/transaction`'s `PurchaseWebhookService` writes its fee rows with it.
- **`libs/balance/src/balance.payin.ts`, new:** `buildPayinCaptured`, the purchase's ledger movement. It was a private method of `PurchaseWebhookService`, which now calls it.
- **`apps/transaction`, the five callback translators:**
  - each one's mapping moved, unchanged, into a pure `*.callback.mapper.ts` next to it;
  - the origin check stays in the service;
  - `apps/transaction/src/upstream/stored-callback.ts` picks the mapper for a stored callback and checks the payload against the provider's schema.

**§1 is kept:** the dashboard calls no other service. It imports these by path, as it already imports `apps/settlement/src/policy` (B18, and now Settle). §1's table now says so.

### What the frontend does with this

This replaces To do #1's first two steps in `PG-Dashboard`'s `new-task.md`, which said to remove the buttons. **Keep them.**
1. **Settle:**
   - keep the per-row and bulk buttons on Settlement › Unsettled;
   - replace the "test action" warning with the answer's `message`;
   - add the response type for `data`. Showing each row's `outcome`, with `releaseAt` for `NOT_DUE_YET`, is optional;
   - say in the confirm that it settles everything due for that merchant and method, not only the selected rows;
   - refetch the Unsettled list after about 2 minutes, or tell the admin to: the rows leave it once the run has settled them.
2. **Resend Callback:**
   - keep the buttons, on PENDING Purchase and Disbursement rows only, since anything else is a 409;
   - show the answer's `message`;
   - show the 422s' messages as they are. They are written for that;
   - add the response type.
3. **The mock:** the same rules and shapes.
4. **Refresh Status and Notify Merchant:** unchanged, as To do #1 says.

**Types:** the request types don't change. The response types are new: `SettleResult` and `ResendCallbackResult`, as above.

### Tests

New specs:
- `apps/dashboard/src/modules/settlement/settle.spec.ts`, 22 tests:
  - every outcome, with the engine's own policy functions;
  - the policy lookup as the engine's;
  - one run per merchant and method, and none when one is waiting;
  - the refusals: no policy, business-days-only, no window or several windows;
  - `FOLLOW_UPSTREAM`;
  - the route's roles, the 201 and 200, the messages, and the request shape through the app's validation pipe.
- `apps/dashboard/src/modules/resend-callback.spec.ts`, 20 tests. Against a faked database and the real ledger writer:
  - a purchase replayed as SUCCESS and as EXPIRED;
  - payouts from Jatelindo, SBI and MotionPay Biller;
  - every refusal, the race with a live callback, a failed notification, the roles and the messages.
- `apps/transaction/src/upstream/stored-callback.spec.ts`, 13 tests. Each provider's payload is mapped both ways, through the live translator and through the stored mapping, and must come out the same. Also the refusals.
- `libs/microservice/src/purchase-fee.spec.ts`, 5 tests, the figures worked by hand from `apps/config`'s arithmetic as it was.
- `libs/balance/src/balance.payin.spec.ts`, 3 tests.

Existing specs:
- `notify-merchant.spec.ts` and `settlement-runs.spec.ts` pass the new constructor arguments.

All 964 tests in dashboard, libs, transaction, settlement and config pass (901 before). `tsc` is clean for the dashboard, transaction, config and settlement apps, apart from errors that were there before this change. ESLint is clean on every changed file.

**A live run against real Postgres, 32 of 32 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations, and real code throughout:
- the dashboard's services;
- `apps/settlement`'s real runner and engine;
- `apps/config`'s real `PurchaseFeeService`;
- `apps/transaction`'s real webhook services and the five providers' real translators;
- a local HTTP server as the merchant's webhook endpoints.

It checked:
- **Settle:**
  - each row's outcome;
  - `NOT_DUE_YET`'s `releaseAt` equal to the engine's;
  - one run per merchant and method, PENDING, due now, with `createdBy` the admin;
  - no money moved by Settle itself, and a second click reusing the waiting run;
  - the real runner finishing both runs `DONE` and settling exactly the `DUE` rows, while a T+2 row, an unselected row on another method, a row with no fee breakdown and a merchant with no policy stayed;
  - PENDING → AVAILABLE for the settled rows only;
  - afterwards, `ALREADY_SETTLED` and a 200 with no run.
- **Resend, purchase:**
  - a callback logged by the live path while the ledger failed, then replayed;
  - status, payment time, net, fee rows and `PAYIN_CAPTURED` legs equal to a purchase the live path settled with the real `apps/config` fee service, figure for figure;
  - the audit row and metadata;
  - the merchant notified with the net;
  - a late live callback ignored, and a second resend a 409;
  - an expiry, the 422s, and `FEE_NOT_CONFIGURED`.
- **Resend, payouts:**
  - MotionPay Transfer, MotionPay Biller, Jatelindo (SUCCESS and rejected) and SBI, each logged by the live path while the ledger failed, then replayed;
  - each with the right status, `paidAt`, provider reference, audit and notification;
  - the same legs as a payout a live callback settled;
  - exactly once against a late live callback;
  - SBI's need-check answer, another payout's callback and the wrong MotionPay rail refused, and those rows left PENDING.
- every balance snapshot equals the sum of its entries.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 60 |
| 🟡 Route exists, answers 422 until built | 2 (rows 43, 46: B10) |
| ❌ No route | 4, all reconciliation, out of scope per D5 |
| Backend route nothing calls | 9, unchanged |

**Also updated with this block:**
- **in this doc:**
  - the 2026-12-01 (B8, B9) block and the 2026-12-03 post-push comparison, each with a correction note;
  - §1's inter-service row;
  - rows 38, 42, 45 and 48, the rows 42–48 note and the §2.6 note;
  - D9's role table;
  - §7.
- **in `new-task-backend.md`:** Progress, Summary, the task table, B2's role table, B8, B9, the Suggested order, Open decisions and Appendix A.
- **in `PG-Dashboard`'s `new-task.md`:** To do #1, P3, the API counts and the appendix rows, in English and Indonesian.

---

## Update — 2026-12-03 post-push comparison (frontend side)

This pass compares backend `fdea571`, pushed to `dev`, with frontend `c570928`. The frontend's tracker, `PG-Dashboard`'s `new-task.md`, was rewritten from it, with the work still to do separated from the work done.

**What was compared:**
- every frontend call against every `apps/dashboard` route, regenerated from both codebases;
- the frontend's three commits after `9d15eaf`, checked against B4–B7 for the first time;
- each backend change since the last comparison (`19af703`), for what it asks of the frontend: B11, B8–B9, B12, B10's manual half, B17/B24/B25/B26, B30's small fixes, B18 and B14;
- `docs/batch/*.md`: only B14 changed them, in two passages on the `'*'` claim. Nothing new for the frontend.

**The frontend's three commits, checked against the backend:**

| Commit | What | Backend side | Result |
|---|---|---|---|
| `59fbea8` | Withdrawal create sends the D21 body | `CreateWithdrawalDto` | ✅ `nominal` as a decimal string, `paymentMethodName`, `bankCode` as the bank's catalogue code, `accountNumber`, an optional `accountHolderName`, no `userId`. A USDT withdrawal sends only `nominal` and `paymentMethodName`, as the DTO requires |
| `27435c2` | Top-up create sends `nominal` as a string and drops the `"undefined"` receipt | `CreateTopupDto` | ✅ `nominal` as a decimal string, `receiptImage` left out |
| `c570928` | Top-up Approve and Reject on PENDING rows only | `TopupService` answers 409 for any other status | ✅ SUCCESS, FAILED, EXPIRED and CANCELLED rows show no buttons |

**The API picture is unchanged since B12:** 66 calls. 57 work, 2 answer 422 (rows 43, 46: Refresh Status, until B10's provider check), and 7 have no route (4 reconciliation, rows 42, 45, 48 removed by B8–B9). Nine backend routes have no caller yet: B12's two, B10's two, B18's three, `GET super-admin/provider-names` and `GET permissions/me`.

*Superseded later the same day by the fifth change: rows 42, 45 and 48 are restored and built, so 60 work and 4 have no route.*

**What each backend change still needs from the frontend,** at `c570928`:

| Backend change | Frontend today | Frontend task (tracker numbering) |
|---|---|---|
| B8–B9 (2026-12-01) | Not done. Settle's buttons and Resend Callback still show, and answer 404; Refresh Status is enabled and answers 422; Notify Merchant shows on every row; the mock answers success to all of them | To do #1. *Corrected by the fifth change: Settle and Resend Callback are built, so their buttons stay* |
| B11 (2026-12-01) | The forms work. The password minimum is 8 for every role, and the mock accepts any current password | To do #3: 16 for SUPER_ADMIN and ADMIN, and the mock's 422 for a wrong current password |
| B12 (2026-12-02) | No screen | N1 |
| B10's manual half (2026-12-02) | No screen | N2 |
| B17 (2026-12-03) | The menu still builds its ability from `GET permissions` | To do #5. Then `GET permissions` and `/:id` can become admin-only: `fetchPermissionAll()` and `fetchPermissionById()` have no caller, so nothing else depends on them |
| B24 (2026-12-03) | The hand-kept `ACTIVATABLE_PROVIDER_NAMES` and `PROVIDERS_NOT_YET_INTEGRATED` | To do #4 |
| B25 (2026-12-03) | The retire confirm already asks admins to close windows first | Nothing required. Optional E, counting upcoming windows, is now cosmetic |
| B26, B30 (2026-12-03) | The mock still describes `INSTANT` as `immediately on capture` | Optional H, mock only |
| B18 (2026-12-03) | No screen | N3. The contract is a proposal |
| B14 (2026-12-03) | The overtake warning is in place | Keep it until B14 reaches `main` (P5) |

Unchanged from the last comparison: "Approve via API" still needs disabling on bank rows (To do #2), and the top-up and withdrawal mock still lacks the 422s, the reject route and the id fix (To do #6).

**D35 is settled.** Its last two frontend items were fixed before the 2026-11-30 comparison but never recorded here, and are checked in the code at `c570928`:
- SBI and NOBU can be activated, with a "not integrated yet" caution (`dbc21b7`);
- the overlap banner drops a pair once its overlap has ended (`5bba869`, `overlapHasEnded()`).

**Correction: B14 is on `dev`, not on a branch.** The 2026-12-03 (fourth change) block said B14 would sit on its own branch, `b14-review`. It was committed on `dev` as `636a870` and pushed with `fdea571`; there is no such branch.
- **Not in `main`:** `main` last took `dev` on 2026-10-28 (`8fe9761`) and is 117 commits behind.
- **Still held for review:** B14 reaches `main` with the next `dev` → `main` merge, together with everything since 2026-10-28 (B1–B18). So review B14 before that merge, or revert `636a870` first if it is turned down.
- **Fixed in both docs:** every mention of the branch now says this.

**Also updated with this block:**
- in this doc: D35 (heading, status, the §5 list, moved from Open to Settled), and B14's branch mentions (the fourth change block, D34, its index row and the §5 list);
- in `new-task-backend.md`: the header, Progress, B14, B17, the Suggested order, Open decisions and Appendix A.

---

## Update — 2026-12-03 backend (fourth change): a `'*'` run leaves a method's own policy alone (B14, held for review)

This is item 10 of the Suggested order in [new-task-backend.md](new-task-backend.md), and the backend half of D34. **It is built but held for the backend dev's review:** it changes what the settlement engine claims. *(Corrected after the push: it was committed on `dev` as `636a870` and pushed with `fdea571`, not on a branch of its own. It is not in `main` yet, and reaches it with the next `dev` → `main` merge. So review it before that merge, or revert `636a870` first if it is turned down.)*

**Nothing changes for the frontend yet.** Keep the overtake warning on the settlement tab (`detectOvertakeRisk()` and the banner, `d35773d`) until this reaches `main`. Remove it then.

**What was wrong (D34):**
- A `'*'` policy in `INSTANT`, `FIXED_DELAY` or `SCHEDULED` gets one run with `paymentMethodName = '*'`, and its claim took ripe purchases on every method.
- A method with its own policy still got its own runs, so whichever run reached a purchase first settled it, on that run's terms.
- So a `'*'` `INSTANT` merchant with a `QRIS` T+2 delay was paid for QRIS within ten minutes. Latent: no merchant with that shape has purchases yet.

**What changed:** before claiming, a `'*'` run looks up the methods its merchant has a policy of their own for, in force at the run's `now`, and its claim skips them. Those methods are settled by their own policy's runs, on their own terms. This is the smaller of B14's two options; the other was fanning every `'*'` mode out per method, as `FOLLOW_UPSTREAM` already is.
- **Unchanged:** a method run, which already resolved its most specific policy; and a `'*'` `FOLLOW_UPSTREAM` policy, which never produces a `'*'` run.
- **Counted only while in force:** a method policy that hasn't started, has ended, or is retired doesn't count. The `'*'` run keeps settling that method until the method's terms apply, and again after they stop.
- **A skipped method waits for its own runs.** If those never come (say, `FOLLOW_UPSTREAM` with no window), its purchases wait too, and show in the "money waiting that should have moved" query. That is the method's own terms winning, not a new failure.
- **The run summary log** names the skipped methods (`skippedMethods`).

All three rows of D34's table now come out right:

| Policies | Before | Now |
|---|---|---|
| `'*'` `FOLLOW_UPSTREAM` + a `QRIS` row | Correct | Correct, unchanged |
| `'*'` `INSTANT` + `QRIS` `FIXED_DELAY` T+2 | QRIS paid within ten minutes | QRIS paid on T+2 |
| `'*'` `FIXED_DELAY` + `QRIS` `SCHEDULED` | Correct only by ordering | Correct by rule |

**Where:** `apps/settlement/src/settlement/settlement.service.ts`: `methodsWithOwnPolicy()`, and one line in `claimBatch()`'s SQL (`p."paymentMethodName" <> ALL($skipped)`). Also on the branch:
- **two docs that described the old claim:** `docs/batch/settlement-explained.md` (the worked claim) and `docs/batch/settlement-policy-explained.md` (§9 and the fan-out note);
- **a doc comment in the dashboard's run DTO:** a `'*'` run now covers every method without a policy of its own.

**Tests:**
- `apps/settlement/src/settlement/settlement.service.spec.ts`, new, 6 tests. They cover:
  - the skipped list and the claim clause;
  - the in-force query at the run's own `now`;
  - nothing skipped without a method policy, and none on a method run;
  - no lookup without a policy;
  - the log.

  The engine as it was fails 5 of them.
- All 901 tests in dashboard, libs, transaction, settlement and config pass, and `tsc` and ESLint are as before.
- **A live run against real Postgres, 9 of 9 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations. `apps/settlement`'s real runner and settlement engine settled seven merchants, and checked:
  - **D34's shape** (`'*'` `INSTANT` + `QRIS` T+2): the `'*'` run settled VIRTUALACCOUNT and DIRECTEWALLET and left both QRIS purchases. Its summary named QRIS as skipped. The QRIS run then settled the 3-day-old purchase and not the 1-hour-old one, which left 9,900.00 in PENDING;
  - a QRIS policy that is upcoming, ended or retired doesn't count;
  - neither does another merchant's;
  - two method policies are both skipped;
  - **baseline:** the engine before this change, on the same shape, settled the 1-hour-old QRIS purchase two days early;
  - every run ended `DONE`, every balance snapshot equals its entries, and every batch matches its purchases.

**For the review:**
- the diff is `settlement.service.ts` (one method and one SQL line), its spec, and the doc lines above;
- the question is Open decisions question 3 in `new-task-backend.md`: this option, or fanning every mode out per method;
- **once it reaches `main`:** tell the frontend to remove the warning, and mark D34 settled.

**Also updated with this block:**
- in this doc: D34 and its index row;
- in `new-task-backend.md`: the header, Progress, Summary, B14, the Suggested order and Open decisions.

---

## Update — 2026-12-03 backend (third change): settlement run and batch history (B18)

This is item 9 of the Suggested order in [new-task-backend.md](new-task-backend.md). `apps/settlement` writes a `SettlementRun` for each merchant at each boundary of its policy, and a `SettlementBatch` for every 100 purchases it settles. Until now no route showed either, so the only way to see what the engine did, or that it was stuck, was SQL.

The frontend has no screen for these yet. **This block is a proposed contract:** change requests are welcome before a screen is built against it.

> **Superseded 2026-12-06:** the frontend built the Runs and Stuck runs tabs against these shapes, field for field. The contract is in use — changing a field here is now a breaking change.

**The routes**, all SUPER_ADMIN and ADMIN only, like the rest of `settlement/*` (`TRANSACTION_OPERATOR_ROLES`):

| Route | Answers |
|---|---|
| `GET settlement/runs` | `Page<SettlementRunDto>`, newest boundary first |
| `GET settlement/runs/stuck` | `Page<SettlementRunDto>` of the runs that need a person, oldest boundary first |
| `GET settlement/runs/:runId/batches` | `Page<SettlementBatchDto>`, in the order they were written. 404 for an unknown run |
| `GET settlement/settled?batchId=` (row 37) | The existing settled listing, narrowed to one batch's purchases. `batchId` is new and optional |

**`GET settlement/runs?merchantId=&status=&paymentMethodName=&from=&to=&page=&size=`:**
- every filter is optional and applies on its own;
- `status` is `PENDING`, `RUNNING`, `DONE` or `FAILED`;
- `paymentMethodName` is a method name, or `*` for runs of a merchant's default policy;
- `from` and `to` are on `dueAt`, inclusive. Unlike `settlement/settled`, either one works alone.

**`GET settlement/runs/stuck?merchantId=&page=&size=`** answers the runs whose `attention` (below) is set.

**A run:**

```json
{
  "id": 41,
  "merchantId": 27,
  "paymentMethodName": "QRIS",
  "dueAt": "2026-12-02T15:00:00+07:00",
  "status": "DONE",
  "attempts": 1,
  "claimedBy": "settlement-7d9f-abcde",
  "claimedAt": "2026-12-02T15:00:30+07:00",
  "finishedAt": "2026-12-02T15:00:30+07:00",
  "failureReason": null,
  "createdAt": "2026-12-02T15:00:00+07:00",
  "createdBy": 11,
  "batchCount": 2,
  "transactionCount": 150,
  "grossAmount": "1500000.00",
  "feeAmount": "15000.00",
  "netAmount": "1485000.00",
  "attention": null
}
```

- `dueAt` is the policy boundary the run settles up to, not when it ran. `createdAt` is when it was enqueued.
- `attempts` counts claims. More than 1 means a pod died or a batch failed and the sweeper put it back. The sweeper gives up at 3.
- `claimedBy` is a pod name: diagnostic, and different after every deploy.
- `failureReason` is the last failed attempt's error. It stays on a run that later succeeded.
- `batchCount` and the four totals are summed over the run's batches. A run that found nothing ripe has 0 batches, which is the normal case.

**`attention`** says why a run needs a person, or is null. Every route derives it by the same rule at the moment of the read:

| Value | When | What it means |
|---|---|---|
| `FAILED` | `status` is `FAILED` | The sweeper gave up after 3 attempts. Terminal |
| `RETRIED` | `RUNNING` with `attempts` over 1, or `PENDING` with any attempt | Claimed more than once. This is the signature finding 10h had for days |
| `LEASE_EXPIRED` | `RUNNING` on its first attempt, claimed over 15 minutes ago | A live sweeper resets it within 5 minutes, so the sweeper isn't running |
| `OVERDUE` | `PENDING`, never claimed, due over an hour ago | The runner claims every 2 minutes, so the runner isn't running |

The stuck view is wider than the documented "Is anything stuck?" query (`docs/batch/settlement-explained.md` §11). That query only looks at `RUNNING` past the 15-minute lease and `PENDING` past an hour. It missed finding 10h because the run kept being swept and claimed again, so it was never `RUNNING` for 15 minutes at a stretch. Counting attempts is what catches it.

**A batch:**

```json
{
  "id": 7,
  "runId": 41,
  "transactionCount": 100,
  "grossAmount": "1000000.00",
  "feeAmount": "8000.00",
  "netAmount": "992000.00",
  "sweptFrom": "2026-12-01T08:00:00+07:00",
  "sweptTo": "2026-12-02T06:00:00+07:00",
  "postedAt": "2026-12-02T15:00:31+07:00"
}
```

- A batch holds up to 100 purchases, one transaction each (500 before `f562a5a`).
- `feeAmount` is gross minus net: the provider's cut and the fees as one figure.
- `sweptFrom` and `sweptTo` are the earliest and latest `paidAt` among its purchases. Descriptive only: the claim never selected by a time window.

**Four things not to do with these:**
1. **Don't compute durations from a run's timestamps.** `claimedAt` is on the database clock, `finishedAt` and `createdAt` on the app's (finding 10c). For a run that settles nothing, `finishedAt - claimedAt` is often negative, and with whole seconds in the API it can show `finishedAt` a second before `claimedAt`.
2. **Don't number batches by id, or count them by id.** Ids have gaps: a run that claims nothing still consumes one (finding 10f). Use `batchCount`, and order by id.
3. **Don't read a `FAILED` run as money stuck for good.** A later `DONE` run of the same policy claims everything ripe, including what the failed run left. A `FAILED` run stays in the stuck view regardless; what should end that is an open question (below).
4. **Don't expect a first failed attempt in the stuck view straight away.** Its `failureReason` shows on the full list at once, but it is flagged `RETRIED` only once the sweeper puts it back, 15 to 20 minutes later.

**What the frontend could build**, when it wants these:
- **A Settlement Runs view:** filters for merchant, status, method and dates, with `attention` as a badge.
- **A run's batches,** in a drawer or a detail page. Each batch links to its purchases through the existing Settled table with `batchId`.
- **A Stuck runs view,** or a count on the Settlement menu, from `GET settlement/runs/stuck`.

**What changed outside the dashboard:** the sweeper's two thresholds, the 15-minute lease and the 3 attempts, moved from `sweeper.service.ts` into `apps/settlement/src/settlement/settlement-run.constant.ts`. The dashboard reads them from there, so the stuck view can't drift from what the sweeper does. The sweeper is otherwise unchanged. The lease's comment no longer says 500 purchases per batch.

**Choices made without the backend dev**, listed in `new-task-backend.md`'s Open decisions, Part 2:
- admins only; merchants and agents don't see runs;
- the four `attention` values and their thresholds. The hour for `OVERDUE` is the documented query's;
- the stuck view includes `FAILED` runs for good;
- `batchId` on `settlement/settled`, rather than a separate purchases route;
- read from the replica, like the other settlement reads.

**Tests:**
- `apps/dashboard/src/modules/settlement/settlement-runs.spec.ts`, new, 19 tests. They cover:
  - each `attention` rule on both sides of its threshold;
  - the shapes as serialized;
  - the filters and orders;
  - the totals read once per page;
  - the 404;
  - `batchId`;
  - the roles;
  - the query validation.
- All 895 tests in dashboard, libs, transaction, settlement and config pass. The dashboard's `tsc` is clean, and `apps/transaction` and `apps/settlement` have the same errors as before. ESLint is clean on every changed file.
- **A live run against real Postgres, 15 of 15 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations. `apps/settlement`'s real runner, sweeper and settlement wrote everything the dashboard read:
  - **a real settlement of 150 captured purchases:** `DONE`, 2 batches of 100 and 50, totals to the cent. A quiet run followed with 0 batches, and the next batch id skipped the one it consumed;
  - `settled?batchId` listed exactly each batch's purchases, and every batch matched the purchases carrying its id;
  - **finding 10h's cycle, with the real runner and sweeper:**
    1. a settlement that fails every attempt is not flagged on its first failure;
    2. it is `RETRIED` once swept back, and `RETRIED` again when claimed a second time. The documented query misses it at that point;
    3. it ends `FAILED` with the sweeper's reason;
  - the stuck view held exactly the `FAILED`, `LEASE_EXPIRED` and `OVERDUE` runs, and not a run due 10 minutes ago;
  - **over HTTP, with the app's real validation pipe, exception filters, interceptors and role guard:**
    - 200 with money as strings and dates in `+07:00`;
    - 404 for an unknown run, and 422 naming both bad filters;
    - 403 for a MERCHANT.

**The API picture now:** unchanged for the 66 frontend calls; row 37 gains an optional `batchId`. Backend routes nothing calls: 9, adding B18's three until the frontend's screens exist.

**Also updated with this block:**
- in this doc: §2 row 37, D9's role table and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B18, the Suggested order, Open decisions and Appendix A.

---

## Update — 2026-12-03 backend (second change): B30's small fixes with no decision in them

This is item 8 of the Suggested order in [new-task-backend.md](new-task-backend.md): seven items from B30 and two notes from B9, all small, none needing a decision. Two of them reach the frontend, and neither needs a change there.

**What the frontend sees:**
- **`releases` for an `INSTANT` policy** now reads `within about 10 minutes of capture`, not `immediately on capture` (`GET merchant/:merchantId/settlement-policy`, row 64). It now agrees with the tab's own hint. The frontend shows the string as it comes and matches it nowhere.
- **`GET merchant/:merchantId/interval` is removed** (row 20). It returned only `{ userId }`, and the frontend stopped calling it on 2026-10-26.

**What changed for the backend:**

| Item | What changed | Where |
|---|---|---|
| The fee cache | After a merchant-fee or shareholder save, the cached copy `apps/config` prices from is dropped **after the commit**, for every row in the batch, deletes included | `apps/dashboard`, `config-merchant.service.ts` |
| Nobu's token | Read under `NOBU`, the same key the 401 refresh already used, not `SBI` | `apps/transaction`, `nobu-qris.auth.service.ts` |
| The dev seed | The `MOTIONPAY` / `QRIS` / `TOPUP` base fee is gone. QRIS carries `PURCHASE` only, so the dashboard's own POST refused it | `apps/config/prisma/seed/config-dev.seed.ts` |
| Callback comments | The webhook services, the three MotionPay callback services, the callback controller and a Jatelindo note now say what the code does: since `503a602` the callback's status is written as it is, and the origin allowlist is the only check | `apps/transaction` |
| `askRetry` | Removed from both webhook services. Nothing has returned `retry: true` since `503a602`; a failure throws, and the controller answers 500 for it all the same | `apps/transaction` |
| The `INSTANT` wording | Built from the settlement engine's `INSTANT_SLOT_MINUTES`, so it follows the slot if the slot changes | `apps/dashboard`, `settlement-policy.dto.ts` |
| `ProviderDto`'s comment | No longer says `BaseFeeDto` lacks `isActive` and `deletedAt` | `apps/dashboard` |
| The interval route | Removed, with its service method and `MerchantIntervalDto` | `apps/dashboard` |
| `docs/upstream/sbi.md` | §6 lists the `DisbursementService.route()` branch as done. Its two credential callouts are corrected: the tracked `.env.example` carries the `SBI_*` keys empty, and no commit ever carried their values (checked in git history) | docs |

**The fee cache, in more detail.** Before, the dashboard dropped the cached fee inside the transaction, for inserts and updates only:
- A fee calculation in `apps/config` landing between that drop and the commit read the old row, which was still the committed one, and cached it again for the whole TTL, 6 hours by default. An updated fee could keep pricing at its old rate for hours.
- The `D` branch skipped the drop, so a delete-only batch left the cached copy in place.

Now each fee in the batch is dropped once, after the commit, and nothing is dropped when the batch is refused or rolls back. A reader that fetched the old row just before the commit and writes it back just after the drop can still win, but that window is one read long, not a transaction long.

**Nobu's token, in more detail.** The read and the 401 refresh used different keys, so the sharing `TokenRedis` exists for was split in two. A token minted after a 401 went where reads never look, and a later read could mint another. If Nobu revokes the previous token when it issues one, that is the refresh storm the class is there to prevent. Nobu carries no traffic yet (B16), so nothing was affected.

**For a dev database seeded before this change:** the seed only adds rows, so the old base fee and its two merchant-fee overrides stay until removed. Either reset and reseed the config database, or run:

```sql
DELETE FROM config."MerchantFee" WHERE "baseFeeId" IN (
  SELECT id FROM config."BaseFee"
  WHERE "providerName" = 'MOTIONPAY' AND "paymentMethodName" = 'QRIS' AND "transactionType" = 'TOPUP'
);
DELETE FROM config."BaseFee"
WHERE "providerName" = 'MOTIONPAY' AND "paymentMethodName" = 'QRIS' AND "transactionType" = 'TOPUP';
```

**Tests:**
- `apps/dashboard/src/modules/config-merchant/config-merchant-hygiene.spec.ts`, new, 8 tests: the cache drops for fees and shareholders, the `INSTANT` wording, and the interval route's absence. The service as it was fails all 5 cache tests.
- `apps/transaction/src/upstream/nobu/qris/nobu-qris.auth.service.spec.ts`, new, 2 tests. Both fail with the old key.
- All 876 tests in dashboard, libs, transaction, settlement and config pass. The dashboard's and config's `tsc` are clean, and `apps/transaction` and `apps/settlement` have the same errors as before. ESLint is clean on every changed file and no longer flags `askRetry`.
- **A live run against real Postgres, 9 of 9 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations. It checked:
  - **the real auth and config dev seeds:** 8 base fees and no `QRIS` / `TOPUP`. Every seeded fee passes `POST super-admin/base-fee`'s checks, so Base Fees can save the whole table, and the removed row is the one that POST refuses;
  - **the real `ConfigMerchantService`, on a single database connection,** so a read outside the transaction can only run once it has committed:
    - an updated fee is dropped when a fresh read already sees the new rate;
    - a deleted fee is dropped when a fresh read finds no row;
    - the shareholder list is dropped once, when a fresh read sees the new split;
    - a refused batch drops nothing.

    The same checks against the service as it was: it dropped the updated fee while still inside the transaction, and never dropped the deleted one;
  - **the `INSTANT` wording,** through the real policy read;
  - **the routes over HTTP:** `GET merchant/:id/interval` is a 404, and `GET merchant/:id/config` still answers.

  The cleanup SQL above was run on PGlite too.

**The API picture now:** unchanged for the 66 frontend calls. Backend routes nothing calls: 6, with the interval route gone.

**Also updated with this block:**
- in this doc: §2 rows 20 and 64, D9's role table, D32 and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B30, the Suggested order, Open decisions and Appendix A.

---

## Update — 2026-12-03 backend: small routes and guards (B26, B25, B24, B17)

This is item 7 of the Suggested order in [new-task-backend.md](new-task-backend.md): four small changes, each planned under its own heading there. Two are new routes for the frontend to switch to, one is a new refusal on a route it already calls, and one is in `apps/settlement`, where no screen sees it.

**What changes, and what the frontend does:**

| Task | Route | What changes | Frontend task |
|---|---|---|---|
| B24 | `GET super-admin/provider-names` (new) | Lists every provider name the system has a client for, and where each stands | Build Activate New Provider's options and its "not integrated yet" labels from it. Then drop `ACTIVATABLE_PROVIDER_NAMES` and `PROVIDERS_NOT_YET_INTEGRATED` |
| B17 | `GET permissions/me` (new) | The signed-in user's own role's permission rows | Point `getPermissionByAuthInfo()` at it, then tell the backend, so `GET permissions` can become admin-only |
| B25 | `POST super-admin/provider/retire` (row 59) | Refused while the provider has a settlement window in force or upcoming | Nothing required: the 422 names the windows. The confirm's "close windows first" line can stay, and could count upcoming windows too |
| B26 | none | A `'*'` `FOLLOW_UPSTREAM` policy fans out over purchase methods only | None |

**`GET super-admin/provider-names`**, SUPER_ADMIN only, like all of `super-admin/*`:

```json
[
  { "name": "MOTIONPAY", "configured": true,  "active": true,  "integrated": true },
  { "name": "TELEANJAR", "configured": false, "active": false, "integrated": true },
  { "name": "JATELINDO", "configured": true,  "active": false, "integrated": true },
  { "name": "SBI",       "configured": false, "active": false, "integrated": false },
  { "name": "NOBU",      "configured": false, "active": false, "integrated": false }
]
```

- Every `ProviderNameEnum` name except `INTERNAL`, in enum order. A name added to the enum appears here with no other change.
- `configured`: a `config.Provider` row exists, active or retired. These are exactly the names `GET super-admin/provider` returns, so Activate New Provider offers the names where it is false.
- `active`: configured and not retired.
- `integrated`: false while the provider can't carry real traffic, which is SBI and NOBU until B16. Activating one is still accepted; the flag is there for the warning. The list is `PROVIDERS_NOT_YET_INTEGRATED` in `@app/microservice`, next to the enum.

**`GET permissions/me`**, all four roles, like `GET permissions`:
- The same row shape as `GET permissions`, filtered to the caller's role from the verified token. Deleted rows are left out.
- A row with no role is left out too. A permission is a standalone row that gets assigned to a role separately, and `roleId` also goes null when its role is deleted, so such a row is assigned to nobody.
- `GET permissions` and `GET permissions/:id` are unchanged: every role still gets every row. `GET permissions` becomes admin-only once the frontend has switched, not before, or every non-admin menu breaks (D8).

**The retire refusal** (row 59) is a 422 `VALIDATION_FAILED` on `[i].name`, like the base-fee refusal:

> still has 2 settlement windows in force or upcoming (TRANSFERBANK BATCH_1, TRANSFERBANK BATCH_2) - close those first by setting their effectiveTo, because retiring leaves them in force and the window upsert refuses a retired provider

- "In force or upcoming" means any window, not soft-deleted, whose `effectiveTo` is null or still ahead. An upcoming one carries its start: `(QRIS DAILY from 2026-12-10T00:00:00.000Z)`.
- A provider that also has an active base fee gets both reasons in one message, separated by `; `.
- A provider retired before this guard, with a window still in force, is told to re-activate it, close the windows and retire it again.
- **An upcoming window can't be removed, only shortened.** `effectiveTo` must be after `effectiveFrom`, and no route deletes a window. So a provider with an upcoming window can be retired only once that window has passed. That is B22's gap, for windows instead of policies; it is noted in `new-task-backend.md`.

**B26, in `apps/settlement`:** `EnqueuerService.runsFor()` now fans a `'*'` `FOLLOW_UPSTREAM` policy out over the methods that have a window **and** can carry a purchase, because settlement claims purchases only. The purchase methods are `PURCHASE_PAYMENT_METHOD_NAMES` in `@app/microservice`: QRIS, VIRTUALACCOUNT and DIRECTEWALLET.
- **Before:** Teleanjar's `BATCH_1` / `BATCH_2` pair on `TRANSFERBANK` logged "several upstream windows for one method" for every wildcard merchant on every tick. That is 144 a day each, about a rail with nothing to settle (build-order finding 10b).
- **Unchanged:** a policy that names a method itself. Whether the policy POST should refuse a payout rail is B27, still a question.
- It fixes 10b's noise, not D34: a `'*'` run in another mode still claims every method (B14).

**Tests:**
- `apps/settlement/src/settlement/enqueuer.service.spec.ts`, new, 16 tests. They cover:
  - the fan-out over the seed's windows, with no error for `TRANSFERBANK`;
  - the two-window refusal on a purchase method, which still fires;
  - a policy naming a method, and a `'*'` policy in another mode, both unchanged;
  - `isPurchasePaymentMethod` over every enum value.

  Removing the filter fails three of them.
- `apps/dashboard/src/super-admin/super-admin.service.spec.ts`, new, 10 tests: B25's refusals, messages and query, and B24's list and role.
- `apps/dashboard/src/modules/permission/permission.spec.ts`, new, 10 tests: `/me` for each role, the unchanged `GET permissions`, and all three routes through Nest's router over HTTP. Declaring `me` after `:id` fails one of them.
- All 866 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean. `apps/transaction` and `apps/settlement` have the same `tsc` errors as before. All four in settlement are `@nestjs/schedule`, which is in `package.json` and the lockfile but not installed in this checkout's `node_modules`; `npm ci` would fix that.
- **A live run against real Postgres, 20 of 20 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations, and the real services. It checked:
  - that `PURCHASE_PAYMENT_METHOD_NAMES` matches the methods `config.PaymentMethod` gives `PURCHASE`;
  - the real enqueuer, on the engine seed's four windows and two wildcard merchants: runs for QRIS and DIRECTEWALLET only, no error, and nothing new on later ticks. The enqueuer as it was before this change logged one `TRANSFERBANK` error per merchant on the same data;
  - retire refused for windows in force, an upcoming window, a window plus a fee, and an already-retired provider, and allowed once the windows were closed through the real window upsert;
  - `provider-names` against the table;
  - `permissions/me` for each role, and over HTTP.

**The API picture now:** unchanged for the 66 frontend calls. Backend routes nothing calls: 7, adding `GET super-admin/provider-names` and `GET permissions/me` until the frontend switches to them.

**Also updated with this block:**
- in this doc: §2 rows 2 and 59, D8, D9's role table, D34, D35 and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B17, B24, B25, B26, the Suggested order, Open decisions and Appendix A.

---

## Update — 2026-12-02 backend (second change): resolve a stuck payout, and list them (B10, items 2 and 3)

This is the manual half of B10 in [new-task-backend.md](new-task-backend.md), item 6 of its Suggested order. A payout the provider never confirmed used to stay PENDING with its money held in RESERVED for good. Now an admin can find those payouts and record what really happened, and the reservation follows.

B10's other half is still open: asking the provider for a payout's status, and with it Refresh Status (rows 43, 46). That waits for a decision on how the dashboard reaches the provider calls.

The frontend has no screen for these yet. This block is the contract.

> **Superseded 2026-12-06:** the frontend built the Stuck payouts tab and its resolve dialog against these shapes, field for field. The contract is in use — changing a field here is now a breaking change.

**The routes:**

| Route | Roles | Effect |
|---|---|---|
| `GET transactions/disbursement/stuck` | `TRANSACTION_OPERATOR_ROLES` (SUPER_ADMIN, ADMIN) | Payouts PENDING longer than N hours, oldest first |
| `POST transactions/disbursement/resolve` | `TRANSACTION_OPERATOR_ROLES` | Records a PENDING payout as SUCCESS or FAILED, moves the reservation, and notifies the merchant. Answers `ResponseDto` with status `UPDATED` |

**`GET transactions/disbursement/stuck?olderThanHours=24&page=1&size=20`:**
- `olderThanHours` is a whole number from 1, 24 by default.
- It answers `Page<DisbursementTransactionDto>`, the listing's own row shape.
- It has no date window. The listing's default 7 days would hide exactly the oldest payouts.

**`POST transactions/disbursement/resolve`:**

```json
{
  "disbursementId": "42",
  "status": "SUCCESS",
  "reason": "Jatelindo support confirmed the transfer by email; their ref JPA-991",
  "evidence": "TICKET-481"
}
```

- `disbursementId`: the row's id, as a number or a string, the same as notify-merchant takes.
- `status`: `SUCCESS` if the provider paid the beneficiary, `FAILED` if it did not. Nothing else is accepted.
- `reason`: mandatory, at most 500 characters, trimmed. `evidence`: optional, at most 500.

What it does, in one transaction:

| | SUCCESS | FAILED |
|---|---|---|
| Status | PENDING → SUCCESS, with `paidAt` set to now | PENDING → FAILED, no `paidAt` |
| Money | The reservation is consumed, and the house's and agents' cuts are credited (`PAYOUT_COMPLETED`) | The reservation goes back to AVAILABLE, whole (`PAYOUT_FAILED`) |

Both outcomes also:
- add a `TransactionAudit` row (`source: "admin:resolve"`);
- record the reason in the payout's `metadata.manualResolution`, as `{ status, reason, evidence, resolvedBy, resolvedAt }`.

Then the merchant gets the payout notification a provider callback would have sent.

The money moves exactly as a provider callback moves it, because both now use one builder in `libs/balance`. The live check below confirms it to the cent.

**The answer:**

```json
{
  "status": "UPDATED",
  "message": "Disbursement 42 resolved as SUCCESS. The merchant was notified.",
  "data": {
    "disbursement": { "id": 42, "status": "SUCCESS", "paidAt": "2026-12-02T17:05:11+07:00", "…": "…" },
    "merchantNotification": { "delivered": true, "detail": null }
  }
}
```

**A notification that fails doesn't undo the resolve.** When the merchant has no payout URL, or its endpoint refuses or doesn't answer:
- `delivered` is false;
- `detail` says why;
- the message reads "… The merchant was not notified: …".

Notify Merchant can then try again.

**What it refuses**, changing nothing:

| Answer | When |
|---|---|
| 409 | The payout is no longer PENDING ("Disbursement 42 is SUCCESS; only a PENDING payout can be resolved") |
| 409 | The payout holds no balance reservation, so resolving it would move money that was never reserved. Only a payout from before `ddb6778` can be like this |
| 404 | No such payout |
| 422 `VALIDATION_FAILED` | A malformed body: a status other than SUCCESS or FAILED, or a blank reason |

**Exactly once, even against a late callback.** The resolve moves the row only if it is still PENDING, and since this change `apps/transaction`'s payout callback writes only if the row is still PENDING too. Whichever comes first owns the money; the other changes nothing. If the provider later reports the opposite of what the admin recorded, the callback is ignored as before. `apps/transaction` now logs that as a warning, and the callback is in `WebhookLog`.

**What changed outside the dashboard:**
- **`libs/balance`:** new `balance.payout.ts`, with `buildPayoutCompleted`, `buildPayoutFailed`, `feeCreditLegs` and `BalanceMovementError`. `apps/transaction`'s `postPayoutOutcome`, the dashboard's withdrawal approve and reject, and the new resolve all build their movements with these. The dashboard's existing movement spec passes against them unchanged.
- **`apps/transaction`:**
  - the payout callback's write is conditional on PENDING;
  - a callback contradicting a recorded final status is logged as a warning.

  Nothing a provider or a merchant sees changes.

**Choices made without the backend dev.** These are listed in `new-task-backend.md`'s Open decisions, Part 2:
- **No minimum age.** Any PENDING payout can be resolved. The stuck list's threshold only helps find the ones worth checking.
- **The reason lives in `metadata`,** because `TransactionAudit` has no column for one.
- **The merchant is notified automatically,** as the callback does.
- **Disbursements only.** A withdrawal is resolved by approve or reject already.

**What the frontend does with this:**
- On Disbursement, for admins, a **Resolve** action on PENDING rows: SUCCESS or FAILED, a reason and evidence, with a confirmation, since it moves money. Its answer's message is written to be shown as it is, including when the merchant wasn't notified.
- A **Stuck payouts** view, or a filter on Disbursement, backed by `GET …/stuck`, with the hours as a setting.
- Refresh Status stays disabled (rows 43, 46).

**Tests:**
- `apps/dashboard/src/modules/disbursement/disbursement-resolve.spec.ts`, 13 tests, with the real ledger writer and the app's real validation pipe. They cover:
  - both outcomes' legs, audit row, reason and notification;
  - the 409s and the 404;
  - a notification that fails;
  - the stuck list's threshold and order;
  - the roles;
  - the bodies.
- `libs/balance/src/balance.payout.spec.ts`, 5 tests.
- 2 new tests in `apps/transaction`'s `disbursement.webhook.service.spec.ts`: the conditional write and the warning.
- The wiring spec now boots the disbursement module with the ledger writer.
- All 830 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean. `apps/transaction` and `apps/settlement` have the same `tsc` errors as before this change, none new.
- **A live run against real Postgres, 20 of 20 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations. It drove the dashboard's real services, with a local HTTP endpoint as the merchant's webhook, and checked:
  - the stuck list's thresholds;
  - both outcomes' rows, entries, audit rows and the webhook each one received;
  - the 409s and the 404 changing nothing;
  - a failing ledger rolling the whole resolve back;
  - a merchant with no webhook URL;
  - every snapshot still equalling the sum of its entries.

  It also drove `apps/transaction`'s real payout callback on the same database, checking that:
  - a callback that read a payout before an admin resolved it posts nothing;
  - a contradicting callback is warned about;
  - a callback-settled payout and a resolved one post identical legs.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 57 |
| 🟡 Route exists, answers 422 until built | 2 (rows 43, 46: B10's status inquiry) |
| ❌ No route | 7: 4 reconciliation, out of scope per D5; rows 42, 45, 48, removed, until the frontend drops their buttons |
| Backend route nothing calls | 5: `GET merchant/:merchantId/interval`, B12's two routes and B10's two, until the frontend's screens exist |

**Also updated with this block:**
- in this doc: D9's role table and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B10, Suggested order, Open decisions and Appendix A.

---

## Update — 2026-12-02 backend: manual balance adjustment (B12)

This is B12 of [new-task-backend.md](new-task-backend.md), item 5 of its Suggested order. An admin can now correct any holder's balance by hand, with a mandatory reason, and read the history of those corrections. That closes D22's last open item, so D22 is settled.

The frontend has no screen for this yet. This block is the contract to build one against.

> **Superseded 2026-12-06:** the frontend built the Balance Adjustment screen against these shapes, field for field. The contract is in use — changing a field here is now a breaking change.

**The routes:**

| Route | Roles | Effect |
|---|---|---|
| `POST balance/adjustment` | `BALANCE_ADJUSTMENT_ROLES` (SUPER_ADMIN, ADMIN) | Corrects one holder's balance. Answers `ResponseDto` with status `CREATED`, and HTTP 201 as the other POST actions do |
| `GET balance/adjustment` | `BALANCE_ADJUSTMENT_ROLES` | The history, newest first, paginated like the transaction lists |

`BALANCE_ADJUSTMENT_ROLES` lists the same two roles as `BALANCE_AGGREGATE_ROLES`, but it is a separate constant, so widening who may read totals never widens who may change them.

**`POST balance/adjustment`:**

```json
{
  "holderType": "MERCHANT",
  "holderId": 12,
  "reason": "Withdrawal 777 was rejected outside the system; its reservation stayed held",
  "evidence": "TICKET-481",
  "legs": [
    { "bucket": "RESERVED", "direction": "DEBIT", "amount": "3000.00" },
    { "bucket": "AVAILABLE", "direction": "CREDIT", "amount": "3000.00" }
  ]
}
```

- `holderType`: `MERCHANT`, `AGENT` or `INTERNAL`.
- `holderId`: the merchant's or agent's user id, as a number or a numeric string. The INTERNAL holder, the house, is always `0`.
- `legs`: one to three, each on a different bucket (`PENDING`, `AVAILABLE`, `RESERVED`).
  - `direction` is `CREDIT` to add or `DEBIT` to subtract.
  - `amount` is a positive money string with up to 2 decimals, the same format as every other money field.
- `reason`: mandatory, at most 500 characters, trimmed. `evidence`: optional, at most 500, for a ticket, a chat thread or a provider export's name.
- **Every leg commits together, or none does.** Moving money between two buckets, such as a stranded reservation back to AVAILABLE, is therefore one request with two legs.

**The answer:**

```json
{
  "adjustments": [
    { "id": 41, "entryId": "1042", "holderType": "MERCHANT", "holderId": 12, "bucket": "AVAILABLE",
      "direction": "CREDIT", "amount": "3000.00", "reason": "…", "evidence": "TICKET-481",
      "createdAt": "2026-12-02T16:44:22+07:00", "createdBy": 2 },
    { "id": 42, "entryId": "1043", "bucket": "RESERVED", "direction": "DEBIT", "…": "…" }
  ],
  "balance": { "holderType": "MERCHANT", "holderId": 12,
               "balanceActive": "10000.00", "balancePending": "0.00", "balanceReserved": "0.00" }
}
```

- Each leg is saved as its own adjustment, in bucket order: PENDING, then AVAILABLE, then RESERVED.
- `entryId` is the ledger entry the adjustment posted. That id is a `BigInt`, which JSON can't carry as a number, so it is sent as a string.
- `balance` is the holder's balance after the adjustment, read in the same transaction. It has the same three fields as `GET balance/merchant/:merchantId`.
- `createdBy` is the admin's user id.

**What it refuses:**

| Answer | When | `fields` |
|---|---|---|
| 422 `VALIDATION_FAILED` | A malformed body, an amount of 0, a bucket in two legs, or an INTERNAL `holderId` other than 0 | the field, e.g. `legs.1.bucket` or `holderId` |
| 422 `INSUFFICIENT_BALANCE` | A debit larger than the bucket holds, or a RESERVED debit that would release money a PENDING payout or withdrawal still holds. The message gives the amounts | `legs.N.amount` |
| 404 | An unknown merchant or agent, e.g. "Merchant 12 not found" | — |
| 409 | An identical adjustment (same holder, bucket, direction, amount and reason) was saved in the last minute. It is taken for a second click. The message says when, and how to save a second one on purpose | — |

Nothing is written when any of these answers.

**`GET balance/adjustment?holderType=MERCHANT&holderId=12&page=1&size=20`:**
- Give `holderType` and `holderId` together, or neither. Neither lists every holder's adjustments.
- It answers `Page<BalanceAdjustmentDto>`, the same item shape as `adjustments` above.
- The legs of one request have adjacent ids, the same reason and the same `createdBy`. Their `createdAt` can differ by a few milliseconds, because Prisma sets it per row.

**Choices made without the backend dev.** These are listed in `new-task-backend.md`'s Open decisions, Part 2, so the backend dev can object:
- **No bucket below zero.** The ledger itself doesn't check, so each bucket the request touches is locked first, in the ledger's own order, and checked.
- **A PENDING payout's reservation can't be released by an adjustment.** A RESERVED debit may not dip into what the holder's PENDING disbursements and withdrawals still hold. The payout's own outcome moves that money later: a callback, B10's resolve, or the withdrawal's approve or reject. Had an adjustment already handed it back, that outcome would move it a second time. Only a reservation whose transaction is already final, stranded by a bug like the one `2427cc7` fixed, can be released here. Until B10 is built, a payout stuck in PENDING has no fix in the dashboard; this refuses the one that would lose money.
- **The one-minute duplicate guard.** It wasn't in the plan. An adjustment's ledger entry is keyed by its own new id, so the ledger's unique key can't catch a double submit the way it catches a replayed webhook. Adjustments for one holder are serialized by a transaction-scoped advisory lock, so two simultaneous submits can't both miss each other.
- **Deleted merchants and agents can be adjusted.** Correcting a closed account's balance is a legitimate use.
- **PENDING can be adjusted.** Settlement later moves each purchase's own amount out of PENDING, whatever the bucket holds. So money should only come out of PENDING to undo a wrong entry there.

**What the frontend does with this:**
- Nothing existing changes.
- When it builds the screen, it is admin-only:
  - a form with a holder, one to three legs, a reason and evidence;
  - the history table under it.

  The 409 and 422 messages are written to be shown as they are.
- The withdrawal approve and reject 409 for a row with no reservation says "Correct it with a balance adjustment". That now has a route to point to.

**Tests:**
- `apps/dashboard/src/modules/balance/balance-adjustment.service.spec.ts`, 20 tests. They use a faked database with the real ledger writer and the app's real validation pipe, and cover:
  - a credit, and a move between buckets;
  - the lock order;
  - below zero, and down to exactly zero;
  - the reservation a PENDING payout still holds;
  - the duplicate guard;
  - the holder checks;
  - the JSON shape;
  - both routes' roles.
- The wiring spec now boots the balance module too.
- **A live run against real Postgres, 21 of 21 checks.** Docker wasn't running, so the `scripts` launchers had no database. The run used PGlite (Postgres in-process, from `@electric-sql/pglite` in `node_modules`) with all 27 auth, config and transaction migrations applied. It drove the real service, the real ledger writer and the dashboard's generated Prisma client. It checked:
  - the entries and snapshot after each adjustment;
  - the stranded-reservation move;
  - a PENDING withdrawal's reservation refused, then released once the withdrawal was final;
  - the 409, 422 and 404 answers, with nothing written;
  - a failure on the second leg rolling back the first;
  - the history and its JSON;
  - every snapshot still equalling the sum of its entries afterwards.
- **Not covered:** two admins at the same instant, since PGlite runs one session at a time, and the HTTP layer, whose role lists the spec checks.
- All 337 tests in `apps/dashboard` and `libs` pass, and `tsc` and ESLint are clean.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 57 |
| 🟡 Route exists, answers 422 until built | 2 (rows 43, 46: B10) |
| ❌ No route | 7: 4 reconciliation, out of scope per D5; rows 42, 45, 48, removed, until the frontend drops their buttons |
| Backend route nothing calls | 3: `GET merchant/:merchantId/interval`, and B12's two routes until the frontend's screen exists |

**Also updated with this block:**
- in this doc: §5 (D22 moved to Settled), D22's write-up, D9's role table, and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B12, Suggested order and Open decisions.

---

## Update — 2026-12-01 backend: the stubbed admin actions are decided (B8, B9)

> **Corrected 2026-12-03: Settle (row 48) and both Resend Callbacks (rows 42, 45) are restored and built.** Removing them was wrong: the frontend was never asked, and it wants both actions. See the 2026-12-03 (fifth change) block at the top. What this block says about Notify Merchant and Refresh Status still holds; its "Removed" rows and its steps 1 and 2 for the frontend are history.

This covers B8 and B9 of [new-task-backend.md](new-task-backend.md). Until now, seven admin actions answered success and did nothing (rows 42–48). Each one is now built, removed, or refused with a clear error:

| Row | Route | Decision | Answers now |
|---|---|---|---|
| 44 | `POST transactions/purchase/notify-merchant` | Built | Re-sends a paid purchase's payin notification |
| 47 | `POST transactions/disbursement/notify-merchant` | Built | Re-sends a final payout's notification |
| 43 | `POST transactions/purchase/refresh-status` | Kept, to be built with B10 | 422 `NOT_IMPLEMENTED` |
| 46 | `POST transactions/disbursement/refresh-status` | Kept, to be built with B10 | 422 `NOT_IMPLEMENTED` |
| 42 | `POST transactions/purchase/resend-callback` | Removed | 404 |
| 45 | `POST transactions/disbursement/resend-callback` | Removed | 404 |
| 48 | `POST settlement/settle` | Removed | 404 |

All of them stay `TRANSACTION_OPERATOR_ROLES` (SUPER_ADMIN, ADMIN). Checked against the frontend's buttons at `c570928`.

**Notify merchant (rows 44, 47):**
- **The body is unchanged:** `{ "purchaseId": "42" }` or `{ "disbursementId": "42" }`.
  - The id is the row's numeric `id`, either as a string, which is what the frontend sends, or as a number.
  - Anything that isn't a whole number from 1 up is a 422.
- **Which rows:**
  - a purchase only when it is SUCCESS: a merchant is never notified of an expired or failed QR;
  - a disbursement once it is final: SUCCESS, FAILED, EXPIRED or CANCELLED;
  - any other status is a 409 that names it, and an unknown id is a 404.
- **What it sends:** the notification `apps/transaction` sent when the callback settled the row.
  - The body is built by the same function, now in `libs/microservice/src/merchant-webhook.ts`, which `apps/transaction` now uses as well.
  - It goes to the same URL, the merchant's `payinUrl` or `payoutUrl`.
  - It goes the same way: a plain JSON POST with no signature header and a 10-second timeout.
- **Answers:**
  - **200** with the message "Merchant notified", only when the merchant's endpoint answered 2xx;
  - **422 `WEBHOOK_URL_NOT_SET`** when the merchant has no URL of that kind. Nothing is sent;
  - **502 `MERCHANT_WEBHOOK_FAILED`** when the endpoint refused, didn't answer within 10 seconds, or couldn't be reached. The message says which, such as "…did not accept the notification: it answered HTTP 500".
- **Audit trail:** each attempt writes a `TransactionAudit` row.
  - Its `source` is `admin:notify-merchant`, or `admin:notify-merchant:failed`.
  - Both status columns hold the row's current status, since nothing changes.
  - `createdBy` is the admin.

**Refresh status (rows 43, 46): kept, but not built yet.** Its 422 says: "Refresh status is not available yet: checking a transaction with its provider is still to be built." Three things stand in the way:
- **It needs a status inquiry for each provider.** Those calls live in `apps/transaction`, behind the provider credentials. For payouts this is B10's item 1, and B10 now covers the purchase half too.
- **The dashboard calls no other service** (§1, "Inter-service calls: None"). Reaching those calls needs that rule changed, or a request that the transaction app picks up on its own.
- **`503a602` removed the provider re-read** from both webhook services. Bringing a provider read back is the backend dev's call.

**Removed (rows 42, 45, 48):**
- **Resend callback:**
  - The stored callback was never verified, so replaying it could only re-apply an unverified body.
  - A row that is already final ignores it anyway.
  - Refresh status is the real version of this action.
- **Settle:** `apps/settlement` settles automatically, at each boundary of the merchant's policy, and claims every purchase that is ripe by then. A hand-started run would change nothing for almost every row on the Unsettled tab.
  - A purchase that isn't ripe stays unsettled whatever run starts.
  - A ripe purchase goes at the next boundary, backlog included.
  - The rows that stay unsettled for good need their cause fixed: a missing fee breakdown, or no policy or window in force.
  - The engine never settles chosen rows. `GET settlement/settled` and `/unsettled` stay.

**What the frontend does with this:**
1. **Settle:** remove the per-row and bulk buttons on the Unsettled tab, and their warning toast. Keep the list. Also remove `settleUnsettledData`, its hook and its mock route.
2. **Resend Callback:** remove the buttons on Purchase and Disbursement, and `resendPurchaseCallback`, `resendDisbursementCallback`, their hooks and their mock routes.
3. **Refresh Status:** disable or hide the buttons until B10, as with "Approve via API". Today a click shows the 422's message as an error toast.
4. **Notify Merchant:**
   - show it only where the backend acts: Purchase rows that are SUCCESS, and Disbursement rows that aren't PENDING. It shows on every row today;
   - the success toast is now true;
   - the 409, 422 and 502 messages are written to be shown as they are;
   - give the mock the same rules.
5. **Types:** none change. `purchaseId` and `disbursementId` stay strings.

**`apps/transaction` changed as well:** its two webhook services now build the merchant notification with the shared builders. What a merchant receives is unchanged: a spec pins the builders to the inline code they replaced, and another checks them against `WebhookPayinSchema` and `WebhookPayoutSchema`.

**Noticed in passing, for the backend:**
- **Stale comments.** The comments on `PurchaseWebhookService.handle`, `DisbursementWebhookService.handle`, the MotionPay callback services and the callback controller still say the provider's status is re-read before anything is written. `503a602` removed that, as `docs/batch/settlement-explained.md` records. Only the IP allowlists stand in front of those writes now. I haven't changed those comments; they're outside this task.
- **Webhook URL validation.** `RegisterWebhookUrlDto`'s `@IsUrl()` accepts IP addresses, private ones included. A merchant can therefore point its webhook at an internal address. `apps/transaction` already posts there on every settlement, and the dashboard now does too when an admin re-sends. Restricting it to public `https` URLs is worth doing.
- **Unsigned notifications.** B9's plan assumed they were "signed as usual", but no merchant notification is signed today. Outbound signing is Step 13 of `docs/merchant/merchant-signature-implementation.md`, which is on hold. Both senders now share one builder, so the signature goes in one place when it lands.
- **Lint.** ESLint flags `askRetry` as unused in both webhook services. It has been unused since `503a602`.

**Tests:**
- `merchant-notification.service.spec.ts`, 8 tests against a real local HTTP server: delivered, refused, unreachable, timed out, and no URL;
- `notify-merchant.spec.ts`, 20 tests: the statuses, the bodies, refresh status's 422 and the ids;
- `libs/microservice/src/merchant-webhook.spec.ts`, 9 tests, and `apps/transaction/src/api-v1/merchant-webhook-body.spec.ts`, 2 tests;
- the wiring spec, which boots both modules.

All 789 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean. The 7 suites that fail without a running stack or the `@nestjs/schedule` package fail the same way without this change.

**Not done:** a live run against a database, because Docker wasn't running.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 57 |
| 🟡 Route exists, answers 422 until built | 2 (rows 43, 46: B10) |
| ❌ No route | 7: 4 reconciliation, out of scope per D5; rows 42, 45, 48, removed, until the frontend drops their buttons |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**Also updated with this block:**
- in this doc: rows 42–48, the §2 count note, D9's role table, and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B8, B9, B10, Suggested order and Appendix A.

---

## Update — 2026-12-01 backend: change password and edit profile (B11)

This is B11, the next task in [new-task-backend.md](new-task-backend.md). The two self-service routes My Profile already calls (rows 65–66) now exist, which settles D36. I checked them against the frontend's form and mock at `c570928`. The frontend already sends the right bodies, so the forms work as they are.

**What each route does now:**

| Route | Roles | Effect |
|---|---|---|
| `PATCH user/profile` | `DASHBOARD_ROLES` | Sets the caller's own login email and display name. Answers the saved `ProfileDto`, the shape `GET user/profile` returns |
| `POST user/change-password` | `DASHBOARD_ROLES` | Sets the caller's own password, given the current one. Answers `ResponseDto<null>` with status `UPDATED`, and HTTP 201 as the other POST actions do |

Both act on the caller's own rows, taken from the token. Neither takes an id.

**The contract, as built:**

`PATCH user/profile`: `{ "name": "Toko Contoh", "email": "toko@contoh.id" }`
- `name`: not empty, at most 100 characters. It goes to `AdminDetail.fullname` for SUPER_ADMIN and ADMIN, to `AgentDetail.fullname` for AGENT, and to `MerchantDetail.businessName` for MERCHANT.
- `email`: a valid address, at most 255 characters. It is written only when it changed. A name-only save still sends the unchanged email, and works.
- An email another user holds is a 422 with `fields: { email: "email is already registered" }`, the message registration gives. Deleted users count too, because the unique index covers them. If two saves race for one address, the index answers 409.
- Any other field in the body is dropped. Phone, address and bank details stay on the admin routes.
- The JWT carries no email, so the session survives an email change. The next sign-in uses the new email.

`POST user/change-password`: `{ "currentPassword": "…", "newPassword": "…" }`
- A wrong `currentPassword` is a **422** with `fields: { currentPassword: "currentPassword does not match" }`. It is never a 401, which the frontend's ky hook would turn into a logout.
- `newPassword` needs **16 characters for SUPER_ADMIN and ADMIN, and 8 for AGENT and MERCHANT.** A shorter one is a 422 on `newPassword`, for example "newPassword must be longer than or equal to 16 characters".
- Tokens already issued stay valid until they expire, because the JWT has no password version to revoke them by.

**Where this differs from D36's write-up:**
- **ADMIN needs 16, as SUPER_ADMIN does.** D36 asked for "16, at least for SUPER_ADMIN". `CreateAdminDto` already creates admins at 16, so allowing 8 would let an admin drop below the bar they were created at. AGENT and MERCHANT keep 8, their registration minimum.
- **A named principal still on its provisioning password gets a 409.** Its row holds `UNSET_PASSWORD`, which can't be verified, and `named-principals.md` keeps the provisioning path apart from every other one. The message points to `POST super-admin/reset-password`, as the warning at its sign-in already does. SUPER_ADMIN resets its own password there; `agentinternal` needs the SUPER_ADMIN to reset it.
- **A password changed in between is a 409.** The new hash is written only over the hash that was checked. Say a SUPER_ADMIN reset lands while someone else is changing the same password with the old one: the reset is not overwritten.

**What the frontend does with this:**
- **No change is needed for the forms to work.** Both bodies and both answers match what `src/api/user.api.ts` and `fake/profile.fake.ts` already use.
- **Optional H becomes 16 for SUPER_ADMIN and ADMIN.** Until it lands, an admin who types 8 to 15 characters gets the 422 on `newPassword` as an error toast.
- **The mock still accepts any current password.** Under D36's 2026-11-29 note, it was to reject a wrong one with the 422 above.
- **The two 409s** show as ordinary error toasts through the existing hook, with the message text.

**Tests:**
- `apps/dashboard/src/modules/user/user-profile.service.spec.ts` has 19 tests, using real argon2 hashes and the app's real validation pipe. They cover:
  - each role's minimum;
  - the 422s and the 409s;
  - a name-only save;
  - an email held by a deleted user;
  - the saved profile being read from the primary.
- All 87 dashboard specs pass, including `roles-coverage.spec.ts`, and `tsc` and ESLint are clean.
- **Not done:** a live run against a database, as B4–B7 had. Docker wasn't running on 2026-12-01.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 55 |
| 🟡 Stub: answers success, does nothing | 7 (rows 42–48: B8, B9) |
| ❌ No route | 4 (reconciliation, out of scope per D5) |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**Not compared in this pass:** the frontend's three commits after `9d15eaf` (`59fbea8`, `27435c2`, `c570928`). By their messages they answer its To do #1–#3. The next comparison checks them against B4–B7.

**Also updated with this block:**
- in this doc: §2.9 rows 65–66, D9's role table, §5 (D36 moved to Settled), D36's write-up, and §7's module checklist;
- in `new-task-backend.md`: the header, Progress, Summary, B11 and Appendix A.

---

## Update — 2026-11-30 post-push comparison (frontend side)

This pass compares backend `19af703` with frontend `9d15eaf`, after the push. The backend side covers B1–B3 (`9201475`) and B4–B7 (`ca09b82`), with their docs. The frontend's tracker, `PG-Dashboard`'s `new-task.md`, was rewritten from this comparison: work still to do comes first, and finished work is in Done.

**What was compared:**
- every frontend call against every `apps/dashboard` route, regenerated from both codebases;
- the pages that call the six routes B4–B7 changed, against those routes' services and DTOs;
- `docs/batch/*.md`: unchanged since `a48f9a5`, with nothing new for the frontend;
- `new-task-backend.md`'s open tasks, for which ones have a frontend side.

**The API picture is what the B4–B7 block below predicted:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 53 |
| 🟡 Stub: answers success, does nothing | 7 (rows 42–48: B8, B9) |
| ❌ No route | 6 (4 reconciliation, out of scope per D5; rows 65–66, B11) |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**The frontend hasn't switched to B4–B7 yet.** Nothing changed on it since `9d15eaf`. Against `19af703` today:
- **creates:** top-up create and withdrawal create answer 422, because `nominal` is a number and the withdrawal body is pre-D21;
- **top-up buttons:** Reject on a SUCCESS top-up, and Approve on a FAILED one, answer 409;
- **API approval:** "Approve via API" on a bank withdrawal answers 422.

Nothing wrong is written in any of these cases. The frontend's To do #1–#5 cover them, together with two mock bugs.

**Found in this comparison:**
1. **The six B9 stubs show a success toast.** The admin sees "Callback resent to provider!", "Status refreshed!" or "Merchant notified!", and believes, for example, that a merchant was notified when nothing was sent.
   - **Frontend:** To do #6, to disable the buttons, or warn as Settle does since `1ad92ba`.
   - **Backend:** recorded under B9.
2. **The New Password minimum is 8 for every role,** in the frontend's form and mock, while D36 and B11 require 16 for SUPER_ADMIN.
   - **Frontend:** Optional H.
   - **Backend:** recorded under B11.
3. **Two places still asked the frontend to hide the My Profile forms:** D36's row in §5's Open table, and B11 in `new-task-backend.md`. D36's own write-up records the 2026-11-29 decision to keep them shown. Both are corrected.
4. **Backend tasks with a frontend side were missing from the frontend tracker.** They are now in its Waiting section:
   - B8, the Settle button's future;
   - B17, `permissions/me`;
   - B20, hiding the Reconciliation page, not agreed yet;
   - B24, the provider names;
   - B25, the retire guard;
   - B28, the notification bell;
   - B29, business days.
5. **Stale comments:** `src/api/transaction-withdrawal.type.ts` still says withdrawal approval is a stub. This is folded into the frontend's To do #1.

**Unchanged:**
- every B4–B7 behaviour recorded in the block below;
- the D31, D33 and D34 questions, and D36 (B11 is still the next task);
- the frontend's Optional A–G.

**No backend code changed in this pass.** Only the docs did:
- this block, and D36's row;
- in `new-task-backend.md`: the header, Progress, B9, B11 and B20.

---

## Update — 2026-11-30 backend (second change): top-ups and withdrawals write for real

The next tasks of [new-task-backend.md](new-task-backend.md), B4–B7. Before this, top-up create, approve and reject and withdrawal create had no route at all, and withdrawal approve and reject were stubs. Now all six write rows and move balances, except withdrawal approval by `API`, which is refused. This settles D21. **B13 (file upload) is deferred to a future release, as decided:** `receiptImage` stays a free string.

**What each route does now:**

| Route | Roles | Effect |
|---|---|---|
| `POST transactions/topup` | `TOPUP_REQUESTER_ROLES`: MERCHANT | A PENDING top-up for the caller's own merchant, with its fee rows. No money moves |
| `POST transactions/topup/approve` | `TRANSACTION_OPERATOR_ROLES` | PENDING → SUCCESS. Credits the merchant's AVAILABLE with `netNominal`, and the house's and agents' cuts (`TOPUP_APPROVED`) |
| `POST transactions/topup/reject` | `TRANSACTION_OPERATOR_ROLES` | PENDING → CANCELLED. No money moves |
| `POST transactions/withdraw` | `WITHDRAW_REQUESTER_ROLES`: MERCHANT, AGENT | A PENDING withdrawal for the caller. Reserves `netNominal` (the amount plus fees) from AVAILABLE into RESERVED, in the same transaction. Short of AVAILABLE: 422 `INSUFFICIENT_BALANCE`, and no row |
| `POST transactions/withdraw/approve` | `TRANSACTION_OPERATOR_ROLES` | `MANUAL`: PENDING → SUCCESS. Consumes the reservation and credits the house's and agents' cuts (`PAYOUT_COMPLETED`). `API`: 422 `NOT_IMPLEMENTED` |
| `POST transactions/withdraw/reject` | `TRANSACTION_OPERATOR_ROLES` | PENDING → CANCELLED. The reservation goes back to AVAILABLE, whole (`PAYOUT_FAILED`) |

Every approve and reject:
- **works from PENDING only.** Any other status is a 409, and an unknown id is a 404;
- **happens once.** The status change is a conditional update, so a double click or a second admin gets a 409. The ledger's unique key is a second guard behind it;
- **is recorded.** It writes a `TransactionAudit` row (`source: 'admin'`), the row's `updatedBy` is the admin, and so is `createdBy` on the balance entries. A manual approval also writes `additionalInfo: { approvalMethod: 'MANUAL' }`.

A withdrawal with no reservation is refused with a 409 on approve and reject, rather than moving money that was never held. Such a row could only have been written before this flow existed.

**The contract (D21, settled):**

`POST transactions/withdraw`:
```json
{
  "nominal": "50000.00",
  "paymentMethodName": "TRANSFERBANK",
  "bankCode": "014",
  "accountNumber": "1234567890",
  "accountHolderName": "PT Contoh"
}
```
- `nominal`: a decimal string, like every money field (§4.1). It is what the holder receives; the fees go on top.
- `paymentMethodName`: `TRANSFERBANK` or `USDT`. It is the name and values the listing already returns, and it replaces `withdrawMethod` (`BANK` becomes `TRANSFERBANK`).
- `bankCode`: TRANSFERBANK only, and required there. It is the `name` that `common/div?div=BANK` returns, which is the bank code, not the `explain` display name. An unknown code, or an e-wallet code, is a 422.
- `accountNumber`: TRANSFERBANK only, and required there. It must match `^\d{8,17}$`, the frontend's rule, now enforced on the server too.
- `accountHolderName`: TRANSFERBANK only, optional.
- USDT takes none of the three, and sending any of them is a 422.
- `userId` is ignored, and dropped by the validation pipe. The holder is always the caller.

The other bodies:
- `POST transactions/topup`: `{ "nominal": "100000.00", "receiptImage"?: string }`. `userId` is ignored here too. `receiptImage` is an optional free label until B13; it is stored as sent, or as an empty string.
- `POST transactions/withdraw/approve`: `{ "withdrawalId": 42, "approvalMethod": "MANUAL" }`. `approvalMethod` is now required.
- `POST transactions/withdraw/reject`: `{ "withdrawalId": 42 }`. On both, `withdrawalId` is the numeric `id`, as a number or a numeric string, so the frontend's `String(record.id)` works unchanged.
- `POST transactions/topup/{approve,reject}`: `{ "topupId": 42 }`, unchanged.

Both creates answer 201 with the new row in `data`, in the listing's shape.

**Fees:**
- **Top-up:** the merchant's INTERNAL / TRANSFERBANK / TOPUP fee, taken out of `nominal`.
- **A merchant's bank withdrawal:** its TRANSFERBANK / WITHDRAW fee, added on top. The provider is the one the merchant has that fee for, as `findProfileProvider` routes a merchant.
- **An agent's withdrawal, and any USDT withdrawal:** no fee, and the provider is recorded as INTERNAL. The schema has nowhere to configure one: `MerchantFee` is per merchant, and there is no USDT payment method to hang a base fee on.
- **No fee configured is a 422 `FEE_NOT_CONFIGURED`** naming the rail, never a silent zero. So is a rail configured for two providers.
- **How it splits:** by the rule `apps/config`'s calculators use. Each cut is rounded half-up to the cent before the net is taken, so `netNominal` always equals `nominal` minus (top-up) or plus (withdrawal) the stored fee rows. The shareholders' rounding residual goes to the largest share, so the agent legs add up to the agent cut exactly.
- **Setup a top-up needs, in any environment:** a super admin adds the INTERNAL / TRANSFERBANK / TOPUP base fee (Super Admin › Base Fees), then gives each merchant a fee on it (the merchant's provider tab). Neither exists in production yet. The dev seed has both for merchant1 and merchant2, but at zero, so a dev top-up carries no fee until an admin sets one.

**For the frontend.** None of these calls worked before, so nothing that worked breaks:
1. **Withdrawal create:**
   - send `nominal` as a string;
   - send `paymentMethodName` (`TRANSFERBANK` / `USDT`) instead of `withdrawMethod`;
   - send `bankCode`, taken from the BANK dropdown's `name`. Today the dropdown's value is `explain`, sent as `bankName`;
   - optionally, send `accountHolderName`.

   Until then the 422 names `nominal` and `paymentMethodName`.
2. **Top-up create:**
   - send `nominal` as a string;
   - stop sending `receiptImage: String(values.receiptImage)`. With the upload field commented out, that sends the literal `"undefined"`, which the backend stores as written.
3. **Top-up actions:** show approve and reject on PENDING rows only. The SUCCESS row's reject and the FAILED row's approve now answer 409. A rejected top-up is CANCELLED, which already shows no buttons.
4. **"Approve via API" on withdrawals:** disable it on every row until API approval exists, not only on USDT rows. It answers 422 today.
5. **A rejection is CANCELLED, on both pages, not FAILED.** FAILED is kept for a payout a provider refuses.

**Not done:**
- **Withdrawal approval by `API`** means sending the payout through a provider. The dashboard has no client to the upstream integrations, which live in `apps/transaction`, and that app's payout callbacks only match `DisbursementTransaction`. It is now its own task, B31.
- **B13, file upload:** deferred, as decided.
- **D22's manual adjustment** remains the only way to correct a balance, and the only way out for a withdrawal row with no reservation.

**Changed outside `apps/dashboard`:** `libs/balance`. `BalanceService.post()` and `reserve()` now take a structural `BalanceWriteTx` instead of `apps/transaction`'s client type. Both apps' generated clients satisfy it as generated, with no cast. The two generated client types cannot be assigned to each other, so typing against either one locked the other out. `BalanceTx` is unchanged for the existing callers.

**Raised, not changed (ground rule §1):**
- **`totalFeeCut` on every listing is too large.** `mapFeeDetails` sums every fee row, including the MERCHANT row, which holds the holder's own net rather than a fee. The frontend's tooltip says it is "nominal minus net nominal". It affects purchases, disbursements and settlement already, and now top-ups and withdrawals. The fix is one line: skip the MERCHANT row. It waits for a go-ahead.
- **Deleting a merchant fee or shareholder doesn't clear `apps/config`'s Redis fee cache.** In `config-merchant.service.ts`, the `D` branch `continue`s past the cache delete. A delete-only batch leaves the fee or shareholder in use for purchases and disbursements until the cache expires. Logged in B30. The dashboard's own fee reads go to the database and are unaffected.

**Verified:**
- `tsc` is clean on `apps/dashboard`, and ESLint and Prettier are clean on every changed file.
- `apps/transaction` and `apps/settlement` show the same type errors with and without this change: `@nestjs/schedule` is missing from the local `node_modules` (it is declared in `package.json`, so `npm install` restores it), and `motionpay-qris.manual.controller.ts:108` has its own error.
- New specs, 47 tests:
  - `fee-split` (13);
  - `balance-movement` (7), each movement also run through the real `BalanceService.post()` validation;
  - `topup.service` (7);
  - `withdraw.service` (11);
  - `request-dto` (8), through the app's real validation pipe, including the frontend's current withdrawal body;
  - `transaction-wiring` (1), which compiles the two modules as the app wires them.
- The dashboard has 8 suites and 68 tests; with `libs/balance` and the disbursement specs, 11 suites and 99 tests, all passing.
- **Run live on 2026-11-30, against a real database: 61 of 61 checks passed.**
  - **The setup:**
    - the dashboard was built from this code (`nest build dashboard`) and run on the local Postgres and Redis containers;
    - it ran against a throwaway database, `b4b7_check`, built from every migration and the auth, config and transaction dev seeds;
    - approvals ran as an ADMIN registered for the run, not as the super admin.
  - **Checked, each against `BalanceSnapshot` read before and after:**
    - **Roles:** an AGENT or the super admin creating a top-up, an ADMIN creating a withdrawal, a MERCHANT approving, and an AGENT rejecting all get a 403.
    - **Top-up create:**
      - merchant2's fee was set through `POST merchant/:id/provider`: 1,000 internal plus 0.5% to agents;
      - a 100,000 top-up came out at a net of 98,500, with the agent cut split 50 / 300 / 150 (10 / 60 / 30%);
      - no balance moved on create;
      - a number for `nominal`, and merchant4, which has no fee, each get a 422.
    - **Approve:** it credits exactly those amounts. Two approvals sent at the same instant got one 201 and one 409, and credited once.
    - **Reject:** CANCELLED, with nothing moved. An odd amount, 12,345.67, adds back to the cent.
    - **Withdrawal create:** 50,000 reserves 51,900 (1,200 provider, 600 internal, 100 agent), routed to MOTIONPAY.
    - **Withdrawal outcomes:**
      - a rejection returns the reservation;
      - a `MANUAL` approval takes it out of RESERVED and credits the house 600 and the agents 10 / 60 / 30;
      - `API` gets a 422 and leaves the withdrawal PENDING;
      - a second approval gets a 409.
    - **Short of AVAILABLE:**
      - a 422, with no row written and nothing moved;
      - an agent holding 1,180 sent two USDT withdrawals of 1,000 at the same instant: one reserved and one was refused.
    - **Bad bodies:** the frontend's current withdrawal body, a USDT withdrawal with a bank code, an e-wallet or unknown bank, and a malformed account number each get a 422 naming the field.
    - **Lists:**
      - merchant2 sees only its own top-ups;
      - agent3 sees its own withdrawals and merchant2's;
      - merchant4 sees neither.
    - **Ledger:**
      - every snapshot equals the sum of its entries, and none is negative;
      - `GET balance/merchant/:id` matches the database;
      - there is an audit row per action, and the entries are attributed to the admin.
    - **Regression:** 30 existing GET routes, called as the super admin, a merchant and an agent, still answer 200.
    - **Server log:** no 5xx and no crash.
  - **Also confirmed:**
    - the transaction dev seed posts its fixtures through `BalanceService` with `apps/transaction`'s own client, so the `libs/balance` type change holds for the existing callers at runtime, not only at compile time;
    - `totalFeeCut` is too large, as raised above: the first top-up showed 100,000.00 for 1,500.00 of fees.
  - **For anyone running it locally:** `superadmin@pg.id` and `agentinternal@pg.id` are created with no password. Their first login uses `INITIAL_SUPER_ADMIN_PASSWORD` or `INITIAL_AGENT_INTERNAL_PASSWORD` from the dashboard's environment (`named-principals.md`). `.env.example` has both keys, but a personal `apps/dashboard/.env.local` copied from an older example may not, so add them there before signing in on a fresh database.
  - **No UAT spec was added.** `merchant-onboard.spec.ts` asserts merchant4 has no fee rows, so the fee setup a top-up needs would collide with it.

---

## Update — 2026-11-30 backend: every route has a role list, and every read is scoped to the caller

A backend change in `apps/dashboard`, the first three tasks of [new-task-backend.md](new-task-backend.md) (B1–B3). It settles D3 and D29. Each role list was checked against what the frontend calls for each role, at frontend `9d15eaf`: **the frontend needs no change.**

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

## Update — 2026-11-29 post-pull comparison (frontend side)

This pass compares backend `79ed2bf` with frontend `cdb3dcb`.
- **Backend:** 2 commits past `742aa16`. Neither touches `apps/dashboard`, `docs/batch/*` or this doc, so every row in §2 stands as it was.
- **Frontend:** 3 commits past `fcb2605`. The first two close the D35 follow-ups; the third is what the 2026-11-24 block below describes.
- Read in source for this pass:
  - `user.controller.ts`, `user.service.ts` (`registerMerchant`), `user-profile.service.ts`, `dto/create-{agent,merchant}.dto.ts` and `validator/email-unique.validator.ts`;
  - `auth.constant.ts` and `auth-info.dto.ts`;
  - `super-admin.service.ts` and `reset-password.dto.ts`;
  - `enqueuer.service.ts`;
  - `microservice.{enum,constant}.ts` and `config-dev.seed.ts`;
  - the payout and QRIS `route()` methods, and `docs/upstream/sbi.md`;
  - `named-principals.md` §5.2 and §7.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `7bd58d8` | SBI as a third payout upstream: DANA, OVO and ShopeePay at open amounts | **Frontend work (D35).** `SBI` joins `ProviderNameEnum`, and the frontend's hand-kept `ACTIVATABLE_PROVIDER_NAMES` doesn't have it, so Super Admin can't activate it. Not ready for traffic yet (`docs/upstream/sbi.md` §6), so the frontend will mark it as not integrated |
| `79ed2bf` | Nobu auth and signature | Same as above for `NOBU`. Nothing routes to it: `PurchaseQrisService.route()` handles MOTIONPAY only |

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `72b523f` | The retire confirm says to close windows first and names how many; a retired provider's window rows are tagged with Correct/Replace/Close disabled | `assertSettlementWindowsAreUsable()`, `loadProviderCatalogue()` | ✅ Correct. Two small edges: rows show as retired while the provider list loads, and upcoming windows aren't counted |
| `f91ce2c` | The pre-save warning and the banner compare effective periods; Close names an upcoming window's date | `inForceWindowsByMethod()`, `effectivePeriodsOverlap` in `assertSettlementWindowsDoNotOverlap()` | ⚠️ The test matches yours, and future-dated conflicts now warn. But an overlap that has already ended still counts, so after one of two clashing windows is closed the banner keeps warning for good (D35) |
| `cdb3dcb` | D29 part 1 (real passwords), part 3 (Create Merchant moved to SUPER_ADMIN/ADMIN), and D36 (self-service forms against a mock) | `CreateAgentDto`/`CreateMerchantDto`, `MERCHANT_REGISTRAR_ROLES`, `registerMerchant`, the user module, `EmailUniqueValidator` | ✅ Part 1. ⚠️ Part 3 and D36 are ahead of the backend: an ADMIN's Create Merchant answers 403, and the self-service forms answer 404 |

**Checked against the code: three corrections to the 2026-11-24 block below.**
- **D29 part 3, who is in `MERCHANT_REGISTRAR_ROLES`.** The block asks you to add `ROLE.ADMIN`. But its decision is that agents no longer register merchants, and with `[AGENT, ADMIN]` an agent can still do it through the API.
  - If the decision stands, the list should be `[ROLE.ADMIN]`. SUPER_ADMIN passes either way.
  - Either way, `registrarIsAgent` keeps working for existing agent tokens. The comment above it ("Merchants are onboarded by their agent…") would then be historical.
  - `agentinternal@pg.id` is no longer needed for registration.
- **D36, a wrong current password must not be a 401.** The frontend's ky hook (`src/utils/ky/hooks.ts`) sends every 401 to the login page.
  - A 401 there would log a user out for mistyping their old password.
  - Use the existing `ApiError.validationFailed({ currentPassword: '…' })` instead: a 422 the hook already shows as a toast.
  - The frontend will update its mock to exercise that path, which it doesn't today.
- **D36, two details of the profile and password routes:**
  - **`@EmailUnique()` can't be reused as-is.** `EmailUniqueValidator.validate()` passes only when no user has the email at all, with no way to exclude one. The form always sends `email`, unchanged or not, so a name-only save would answer "email is already registered". The update needs a check that ignores the caller's own row.
  - **Min 8 is below what SUPER_ADMIN is held to.** That is the registration minimum. `ResetPasswordDto` is `@MinLength(16)`, and `named-principals.md` §5.2 requires 16 in production for the named principals. A self-service change at 8 would let `superadmin@pg.id` drop below that. Use 16, at least for SUPER_ADMIN.
  - Not an issue: the JWT carries `userId`, `profileId` and `role`, not the email, so an email change doesn't touch the session.

**Frontend, two items ahead of the backend — decided: ship as-is, not hidden again.** Both stay visible; the two backend pieces below are what's needed to make them work for real, and until then each answers its own error as a normal toast, not a silent break:
- Create Merchant for ADMIN (403 until `MERCHANT_REGISTRAR_ROLES` changes — row 5, D29 part 3);
- the self-service forms (404 until rows 65–66 exist — §2.9, D36).

> *2026-11-30: the first is fixed. `MERCHANT_REGISTRAR_ROLES` is `[SUPER_ADMIN, ADMIN]`, with AGENT dropped as this block suggested. See the 2026-11-30 block. The second still waits on rows 65–66.*

**For you, small, noticed in passing (outside `apps/dashboard`):**
- **`PROVIDER_CALLBACK_USER_ID` maps both `SBI` and `NOBU` to `SYSTEM_05`.** Its own comment says the map is total so that each new upstream gets a principal of its own. `RESERVED_01` (id 6) is free, and audit columns would otherwise not tell SBI callbacks from NOBU ones.
- **`NobuQrisAuthService.resolveToken()` caches Nobu's token under `providerName: ProviderNameEnum.SBI`**, with context `NOBU_TOKEN_CONTEXT`. It looks like a copy slip; it only stays harmless while SBI caches nothing under the same context.
- **`docs/upstream/sbi.md` §6 still lists "No SBI branch in `DisbursementService.route()`".** The branch exists since `7bd58d8`.
- **The dev seed now activates SBI and NOBU automatically.** `DEV_PROVIDERS` is derived from the enum, so both appear in every dev provider dropdown, with no base fees.
- **A provider-list endpoint** would end the frontend's hand copy of `ProviderNameEnum`. This is the first time it drifted (D35 item 5).

**Re-checked, unchanged:**
- D21 (withdrawal create/approve), D31's and D33's questions, and D34's backend half.
- The dev seed's `MOTIONPAY`/`QRIS`/`TOPUP` base fee.
- `settlement-policy.dto.ts:248`'s `"immediately on capture"`.

---

## Update — 2026-11-24 frontend-initiated: merchant registration opens to ADMIN/SUPER_ADMIN, plus two new self-service endpoints

Frontend-initiated, not a backend pull: three decisions made on the frontend side this pass, two of which need one thing each from you. Read in source: `auth.constant.ts` (`MERCHANT_REGISTRAR_ROLES`), `roles.guard.ts`, `user.controller.ts`/`user.service.ts` (`registerMerchant`), `named-principals.md` §7.

**1. Merchant registration moves from AGENT-only to ADMIN/SUPER_ADMIN-only (D29, part 3 - new).**
- Decision: agents no longer register merchants; ADMIN and SUPER_ADMIN do, from the dashboard's own Create Merchant screen (`/acc-management/create-merchant`, now gated `["SUPER_ADMIN", "ADMIN"]`, was `["AGENT"]`).
- **SUPER_ADMIN needs nothing from you.** It already reaches `registerMerchant` - `RolesGuard` lets it through any `@Roles()` as a wildcard (`roles.guard.ts:39`), and `registrarIsAgent` already degrades gracefully for a non-agent caller (no `AgentShareholder` row, no FK violation on `agentId`). Same shape as the SUPER_ADMIN-registered merchant D31's side question already describes ("has none").
- **Plain ADMIN does.** `MERCHANT_REGISTRAR_ROLES` is `[ROLE.AGENT]` only, and ADMIN gets no wildcard, so it gets a 403 today. **Needed: add `ROLE.ADMIN` to `MERCHANT_REGISTRAR_ROLES`.** Nothing else - `registrarIsAgent`'s existing check already covers an ADMIN caller the same way it covers SUPER_ADMIN.
- This also answers the question `named-principals.md` §7 raised and left open: "Decide whether SUPER_ADMIN belongs in `MERCHANT_REGISTRAR_ROLES` before turning it on." Decided: yes, and ADMIN too.

**2. D29's password question is answered: (a) admin-entered, with a (b)-style generate button - needs nothing from you (D29, part 1 - closed).**
- `createAgent()` and `createMerchant()` now send a real `password` (both hardcoded `"password123"` before). The create-agent/create-merchant forms have a password field the admin can type into or fill with a client-generated one; nothing is sent anywhere until submit. Still `@MinLength(8)`, matching both DTOs unchanged.
- After a successful create, a modal shows the new account's email and password once, for the admin to copy, and warns it won't be shown again.

**3. Two endpoints the frontend now calls against its own mock, and needs for real (rows 65-66, new; D36).**
- `named-principals.md` §7: "The password-change API is still needed: 'change my own password' requiring the current one... There is no password endpoint in the dashboard today." This is that endpoint, plus a matching self-service profile-edit one - both scoped to the caller's own row.
- See §2.9 and D36 for the full shapes.

> *2026-11-29: checked against the code. Three corrections apply: `MERCHANT_REGISTRAR_ROLES` should drop AGENT if agents no longer register; a wrong current password should be a 422, not a 401; and the profile update can't reuse `@EmailUnique()` as-is, and the self-service minimum should be 16 for SUPER_ADMIN. See the 2026-11-29 block.*

---

## Update — 2026-11-23 post-pull comparison (frontend side)

This pass compares backend `742aa16` with frontend `fcb2605`.
- **Backend:** 5 commits and a merge past `5a8147d`, which was this doc's 2026-11-20 entry. None touches `apps/dashboard`, `docs/batch/*` or this doc, so every row in §2 stands as it was.
- **Frontend:** 3 commits past `e8fc4da`, all answering D35, checked here for the first time.
- Read in source for this pass:
  - `super-admin.service.ts` (`upsertBaseFee`, `assertBaseFeeReferencesResolve`, `loadProviderCatalogue`, `findAllBaseFee`, `upsertSettlementWindow`, `assertSettlementWindowsAreUsable`, `upsertProvider`, `assertProvidersCanRetire`);
  - `config-common.service.ts`;
  - `microservice.enum.ts`;
  - `enqueuer.service.ts`;
  - config migration `20261105200000` and `config-dev.seed.ts`;
  - the two changed services below.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `f9a5a88` | A non-terminal payout callback no longer hands the reservation back | No task. "Reserved Balance" now includes PENDING payouts until a SUCCESS or FAILED callback. A Jatelindo payout answered `A01`/`E99`/`E18` that never gets a terminal callback stays reserved for good, and no dashboard route can resolve it. The frontend tracks this as a waiting item; see D22 |
| `f562a5a` | Settlement batches: `CLAIM_LIMIT` 500 → 100, with an explicit 120 s transaction timeout | No task. Before this, a merchant with a backlog could never be settled (10h). It matters for a future run/batch history screen |
| `b851c40` | Build-order 7b, 10g and 10h | — |
| `1c772b3`, `a47af71` | `uat-local` payout cron | — UAT now has payouts. Amounts ending 78–81 stay PENDING (`E18`), and 97 (`CREATE_500`) has no `bankReference` |
| `742aa16` | Merge | — |

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `1b0b039` | D35 #1: Activate New Provider; the mock's provider and base-fee stores shared across fake entry files | `ProviderNameEnum`, `upsertProvider()` | ✅ Offers `ProviderNameEnum` minus `INTERNAL`, less the names the GET already returns |
| `4b60f52` | D35 #2: Add Base Fee, the existing/deleted warnings and the restore confirm. D35 #3: label normalize, `timezone` on Correct and Replace, a pre-save multi-window warning, and Close's last-window line | `upsertBaseFee()`, `assertBaseFeeReferencesResolve()`, `loadProviderCatalogue()`, `findAllBaseFee()`, `config-common.service.ts`, `upsertSettlementWindow()`, `runsFor()` | ✅ #2, #3a, #3b and #3d. ⚠️ #3c checks only windows in force today |
| `fcb2605` | Optional follow-ups: the FOLLOW_UPSTREAM hint, payout rails labelled, the base-fee provider filter, a retire warning, and display labels | `runsFor()`, `assertSettlementWindowsAreUsable()`, `PaymentMethodNameEnum` | ✅ The hint, labels and filter. ⚠️ The retire warning gives the wrong order |

**D35: the go-live gaps are closed.** A partner can now be brought live in production from the UI: activate it (row 58), add its base fees (row 56), then its windows (row 61).
- **The base-fee form can't build a triple you'd refuse:**
  - its providers are the active rows of row 60, which is your `knownProviders`;
  - its methods come from `common/div?div=PAYMENT_METHOD_<type>`, which filters on the same `transactionTypes` your POST checks.

Two small frontend follow-ups keep D35 open:
- **Retire, then close, doesn't work.**
  - The retire confirm says to close the partner's windows "separately on Settlement Windows".
  - After a retire, `assertSettlementWindowsAreUsable()` refuses those windows (`provider 'X' is not configured`), so Close, Correct and Replace all fail until the provider is re-activated.
  - The frontend will reword the confirm to say close them first, and lock a retired provider's rows.
- **The pre-save multi-window warning checks only today.**
  - `draftWillCreateMultipleInForce` returns false for a future-dated draft.
  - `inForceWindowsByMethod(now)` runs on every tick. So a future-dated window beside an open-ended one on the same method puts two in force from its start date, and `runsFor()` then skips the method.
  - That is how a partner switch on a date is entered. The frontend will compare effective periods instead.

**For you, small:**
- **Retiring a provider and its windows.** The 2026-11-20 block noted that retiring leaves a provider's windows in force. They also can't be closed afterwards, because the window upsert refuses a retired provider.
  - So the only order that works is: close the windows, deactivate the fees, retire. Recovery is re-activate, close, retire again.
  - Two options, neither urgent:
    - refuse retire while the provider has an in-force or upcoming window, as `assertProvidersCanRetire()` already does for active base fees;
    - or let an entry through for a retired provider when it only sets `effectiveTo` on a stored row.
  - Either way, D27's "Retiring one" now states the order.
- **The dev seed has a base fee your own POST would refuse:** `MOTIONPAY`/`QRIS`/`TOPUP` in `DEV_BASE_FEES` (`config-dev.seed.ts`). QRIS supports `PURCHASE` only (migration `20261105200000`).
  - It is exactly the "inserts successfully and then never matches" row that `assertBaseFeeReferencesResolve()`'s comment describes.
  - On a dev database, Super Admin > Base Fees lists it, and any edit fails with `[0].transactionType: QRIS supports PURCHASE, not TOPUP`.
  - Dropping the row, or moving it to `TRANSFERBANK`, fixes it.
- **A payout that never resolves, after `f9a5a88`.** Holding the reservation is the right call. But nothing in `apps/dashboard` can then inquire, resolve or release it, so the money stays in RESERVED until a callback that may never come. Worth deciding whether that is a provider status inquiry, a manual resolve with an audit trail, or part of D22's adjustment.

**Re-checked, unchanged:**
- D29 part 1 (the hardcoded password), D21 (withdrawal create/approve), D31's and D33's questions, and D34's backend half.
- Both nits from the 2026-11-20 block: `settlement-policy.dto.ts:248` still says `"immediately on capture"`, and `ProviderDto`'s comment is still stale.

---

## Update — 2026-11-20 post-push comparison (frontend side)

This pass compares frontend `e8fc4da` (3 commits past `6bc1bb9`) against backend `9ea132f`.
- The backend is unchanged since the 2026-11-19 pass: there is no new commit on `dev`, and `docs/batch/*` is unchanged.
- Read in source for this pass:
  - `super-admin.controller.ts`, `super-admin.service.ts` and their five DTO files;
  - `roles.guard.ts` and `auth.constant.ts`;
  - `enqueuer.service.ts`;
  - config migration `20261105200000` and `config-dev.seed.ts`.

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `d35773d` | D34's frontend half: the overtake warning (tab and modal), a purchase-only method dropdown, and the `INSTANT` hint | `EnqueuerService.runsFor` | ✅ Correct. It warns exactly for a current or upcoming non-`FOLLOW_UPSTREAM` `'*'` row beside a method row. D34 is now open on the backend side only |
| `ea57c4e` | `ADMIN` added as a fourth frontend role, with the same access as `SUPER_ADMIN` | `RolesGuard`, `AGENT_ADMIN_ROLES`, `MERCHANT_TERMS_ROLES`, `MERCHANT_REGISTRAR_ROLES` | ✅ Matches. Every route opened to ADMIN is either un-gated or lists ADMIN. Create-merchant stays AGENT-only, and `super-admin/*` stays SUPER_ADMIN-only. Closes the known gap in the 2026-11-16 block and row 6's residual gap |
| `e8fc4da` | The five §2.7 screens (reset password, register admin, providers, base fees, settlement windows), plus the old Provider menu narrowed to `ADMIN` | `SuperAdminService` and the five DTOs | ⚠️ Every call matches its contract, but three screens can't do a production go-live → **D35** (frontend). Settles **D25** |

**New: D35 (frontend only).** The screens were tested against a mock that mirrors the dev seed, so the production starting state never showed up:
- **Providers:**
  - The screen can retire and re-activate listed rows, but nothing POSTs a name that was never configured, and production `config.Provider` holds `INTERNAL` alone.
  - So row 58's step, "required before any base fee or settlement window can be created for that partner in production", can't be done from the UI.
- **Base fees:**
  - The screen edits existing rows only, and production has none (D25: "the endpoints above are how real rates get in").
  - Separately, any save of a soft-deleted row restores it (the update writes `deletedAt: null`), and the screen doesn't say so.
- **Settlement windows**, four small fixes:
  - the label is upper-cased by CSS only;
  - Correct omits `timezone`, so the update resets it to `SETTLEMENT_TIMEZONE`;
  - there is no pre-save warning for a second in-force window (row 61 asks for one);
  - Close on a purchase method's only window says nothing about `FOLLOW_UPSTREAM` stopping there.

Full write-up: D35.

**D25 settled.** Its one caller-side change was to send `isActive` as a JSON boolean and surface the 422s. The base-fee screen does both: it sends `isActive: row.isActive`, and the ky error hook joins the `[i].field` messages into one toast.

**For you, small, no frontend impact:**
- `MerchantSettlementPolicyDto` (`modules/config-merchant/dto/settlement-policy.dto.ts:248`) still derives `releases` as `"immediately on capture"` for `INSTANT`.
  - `INSTANT` is a ten-minute slot (`INSTANT_SLOT_MINUTES = 10`).
  - The frontend tab shows its own hint rather than this string, but a merchant-facing read (the D33 question) would show it.
- `ProviderDto`'s doc comment (`super-admin/dto/provider.dto.ts`) says `BaseFeeDto` "omits both `isActive` and `deletedAt`". It has carried both since `1f8fda1`.
- Not a defect, but worth knowing for D26/D27: retiring a provider leaves its settlement windows in force, because `inForceWindowsByMethod` has no provider filter.
  - So a retired partner's window keeps driving `FOLLOW_UPSTREAM` on its method.
  - A replacement partner's window on the same method then makes two in force.

**Re-checked, unchanged:** D29 part 1 (the hardcoded password); D21 (withdrawal create/approve); D31's and D33's questions; D34's backend half.

> *2026-11-23: D35's three gaps were fixed the same day (`1b0b039`, `4b60f52`), and two small follow-ups remain. See the 2026-11-23 block.*

---

## Update — 2026-11-19 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `9ea132f` (12 commits past `b3a57bc`) against frontend `6bc1bb9`. **No commit in this pull touches `apps/dashboard`**, so every row in §2 stands as it was. The frontend has no code change since `0021acb`; `6bc1bb9` only updates `new-task.md`. What reaches the dashboard comes from `apps/settlement` and `apps/transaction` behaviour, each read in source:

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `9ea132f` | Doc: build-order Step 10, findings 10a–10f | **Frontend work — D34.** Finding 10b: a `'*'` policy in a mode other than `FOLLOW_UPSTREAM` gets one run that claims every method, so a stricter per-method policy is overtaken; and settlement only claims purchase methods. Confirmed in `enqueuer.service.ts` and `settlement.service.ts` |
| `36e7fb3` | A zero fee share gets no balance leg | No task. The registering agent's 0% shareholder row (D33 notes) was rolling back captured payments: the callback answered 500 and the provider gave up. Fee-detail rows still list the 0.00 share |
| `2427cc7` | A payout that fails at create releases its reservation | No task. "Reserved Balance" stops accumulating failed payouts. Strengthens D22: the stranded money had no way back |
| `7bc4662` | `uat-local` Jatelindo fake, plus the empty-`DisbursementResponse` fix in `jatelindo-transfer.service.ts` | No task. A payout the provider accepted (`A01`) is no longer marked FAILED; its `bankReference` may be null until the callback |
| `a48f9a5` | `docs/batch/balance-explained.md`: the payout movement | No task now. A payout reserves `netNominal`, nominal plus every fee, from AVAILABLE; it matters when withdrawal create is designed (D21) |
| `8bb4947`, `d75ec42`, `1011732`, `7935cc1`, `adb1ddc`, `845684e` | `uat-local` Steps 4–9 and the build-order doc | — Finding 9a: a QRIS create that times out leaves the purchase PENDING for good, because its `providerReference` is never written. Recovery is the reconciliation file, which doesn't exist yet |
| `ecd80f7` | Doc: the 2026-11-16 frontend blocks and D33, committed | — |

**New finding (D34), the frontend side of 10b.** Three small frontend fixes:

- the settlement-policy tab shows a method row as overriding `'*'`, which settlement doesn't guarantee for a `'*'` row in `INSTANT`/`FIXED_DELAY`/`SCHEDULED`;
- its method dropdown offers payout rails, which settlement never claims. The backend accepts them: `loadPaymentMethodNames` checks existence only;
- its `INSTANT` hint says "the moment the payment succeeds", where `INSTANT` is a ten-minute slot.

The wildcard claim itself needs a backend fix. See D34.

**Re-checked, unchanged:**

- D29 part 1: `password: "password123"` is still in both `createAgent()` and `createMerchant()`.
- D21: withdrawal create still sends `withdrawMethod`/`bankName`, and approve/reject are still stubs.
- None of the five §2.7 screens has been started.
- D31's and D33's questions are still open.

---

## Update — 2026-11-16 frontend fix (second pass, same day)

Frontend wired the settlement-policy tab to D32's contract (D33), found earlier the same day in the pass below. Checked against `ConfigMerchantService` and `UpsertMerchantSettlementPolicyDto`:

- ✅ **Request shape fixed.** The POST now sends an array, always including the required `businessDaysOnly: false`. The type is renamed `UpsertMerchantSettlementPolicyDto` (from `CreateMerchantSettlementPolicyBody`), matching the DTO name.
- ✅ **Effective From added**, defaulting to now, sent at whole-second precision with an explicit offset (`dayjs(v).startOf("second").format()`), so a correction's round trip actually matches the natural key.
- ✅ **Correct-in-place added.** A new "Correct" action on every row (current, upcoming, history) disables both `paymentMethodName` and `effectiveFrom` - both part of the natural key - and resends `effectiveFrom` exactly as the GET returned it. The end-date field starts blank even when correcting, so leaving it untouched omits the key rather than risking a `null` that would re-open a superseded row.
- ✅ **Listing caught up.** `MerchantSettlementPolicyDto` gained `releases`/`deletedAt`; the screen now splits Current/Upcoming/History instead of showing a future-dated row under History.
- ✅ **Role gating added.** The whole tab, not just its write actions, is now hidden for any role but `adminSuper` - a merchant can no longer reach the admin-only routes at all. No frontend `ADMIN` role exists yet, so today this also hides it from a hypothetical ADMIN login; tracked as a known gap, not re-opening D33. *(Closed 2026-11-19, `ea57c4e`: the frontend has an `ADMIN` role, and the tab admits SUPER_ADMIN and ADMIN, matching `MERCHANT_TERMS_ROLES`.)*
- ✅ **Mock brought to the same contract**, including the business-rule 422s checked across the whole batch, the DTO-shape 422s keyed by the first failing entry's bare field name, the "a later schedule already starts" refusal, and the empty-array/duplicate-key 400s.
- Verified in the browser against the mock, with state persisting correctly across page reloads: adding `FIXED_DELAY` T+2 for `'*'` correctly superseded the prior active row, closing it in history at exactly the new row's `effectiveFrom`; correcting the new row's `delayDays` kept the identical `effectiveFrom` and stayed the sole active row; the superseded rows stayed closed throughout; submitting `FIXED_DELAY` with no `delayDays` left the save blocked.

Committed on the frontend as `1a2bf47`. Not done this pass, left as a disclosed gap: mapping business-rule field errors onto the specific form field, rather than relying on the existing global toast that already joins them into one line.

**Also on the frontend, `0021acb`: My Profile is rebuilt as a read-only view (row 4).** Its "Save" and "Change Password" used to show a fake success toast with no request behind them. That matches the backend: `UserController` serves `GET user/profile` and nothing else for the signed-in user, with no update-profile, change-password or avatar-upload route anywhere in `apps/dashboard`. The edit form and password modal are hidden behind flags until those routes exist, and the profile types now carry `bankCode` (`4d1a0f8`). No backend action is implied; the missing change-password route is already noted under D29.

---

## Update — 2026-11-16 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `b3a57bc` (21 commits past `28aa7ec`) against frontend `0ca459f`. The frontend has **no code change** since `bd0c56f`; `0ca459f` only updates `new-task.md`. Each backend change below was read in source, not only from its commit message.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `64bcbdb` | `POST` / `GET merchant/:merchantId/settlement-policy` (D32, rows 63–64), gated `@Roles(SUPER_ADMIN, ADMIN)` | **Frontend work — D33.** The policy tab's client was written against its own mock before the endpoint existed, and its write does not match the shipped contract |
| `bcb6f06` | The registration default policy row is written on a whole second | Nothing to build: send back the `effectiveFrom` string the GET gave you. Merchants registered before 2026-11-14 still supersede instead of correcting (D32's caveat) |
| `0eb0865` | Doc: that caveat, in D32 | — |
| `4d1a0f8` | `uat-local` steps 04–05, **plus** `bankCode` added to `ProfileAgentDetailDto` / `ProfileMerchantDetailDto`. The profile DTO is an allowlist (`DtoHelper.assign`), so the column was not served before | Additive. The frontend's matching types in `src/api/user.type.ts` lack it; add it when a screen needs it. Row 4 |
| `e383917` | `docs/batch/settlement-policy-explained.md` §10/§12/§14 brought back to the code | **Matters for the optional settlement-window screen (row 61).** Settlement resolves a window by **payment method alone**, so a method with more than one in-force window is skipped by the enqueuer and cannot settle under `FOLLOW_UPSTREAM` today — Teleanjar's `BATCH_1`/`BATCH_2` pair on `TRANSFERBANK` is exactly that case |
| `2af49cb` | What the first live run of the inject chain found | No contract change. Confirms that `registerMerchant` gives every agent-registered merchant a **0%** shareholder row for the registering agent (pre-existing since `f25343c`); see the D33 notes |
| `440e28f`, `78a615e`, `931500e`, `0b8a89a`, `83a86fb`, `1ea0978`, `ea13f4c`, `bc17567`, `4700e23`, `46df966`, `58e041b`, `b3a57bc`, two merges | `uat-local` harness and inject chain | — |
| `f0986ec` | Doc: the 2026-11-11 frontend-side blocks, committed | — |

**New finding (D33): the frontend's settlement-policy client predates D32.** URLs and the GET envelope already match. The write does not:

- the POST sends **one object** where the route takes an array;
- it has no `businessDaysOnly` and no `effectiveFrom`, both of which are required;
- there is no way to correct a row in place.

Separately, the tab is shown to `MERCHANT`, which the new `@Roles()` now refuses with a 403. Against the real API the first save fails as a 422 **with an empty field map**, so the toast does not say what is wrong. It is frontend-only to fix; see D33, which also carries two backend questions: should merchants read their own terms, and how does a mistaken future-dated policy get removed?

**Re-checked, unchanged since the last pass:**

- D29 part 1: `password: "password123"` is still in both `createAgent()` and `createMerchant()`.
- Withdrawal create still sends `withdrawMethod`, and approve/reject are still stubs (D21).
- None of the five §2.7 screens has been started.
- D31's "clear to none" question is still unanswered.

---

## Update — 2026-11-14 settlement-policy dates are whole seconds now

One behaviour correction to yesterday's endpoint, found by running the local
injection chain against a live stack for the first time.

Dates leave this API at **second precision** — `2026-11-14T23:28:56+07:00` —
but the default policy row created at registration was written straight off the
clock, milliseconds and all. Since `effectiveFrom` is part of that table's key,
the value you were served was never quite the value stored: posting it back to
correct a merchant's starting terms missed by a fraction of a second, and the
server superseded instead of correcting, leaving two rows where you expected
one.

**For the frontend: keep doing the obvious thing** — send back the exact
`effectiveFrom` string the GET gave you. That now works. For merchants
registered **before today** it still supersedes, so an edit to their starting
terms leaves a `'*'` row whose `effectiveFrom` and `effectiveTo` are in the same
second. Harmless — newest row still wins and the merchant settles on the terms
you entered — but it will look odd in a history listing. **D32** has the table
of which rows are affected.

Fixed in `bcb6f06` with `DateHelper.nowAtApiPrecision()`. Rows written before it
keep their milliseconds; nothing backfills them.

---

## Update — 2026-11-13 the settlement-policy controller, and where it lives

`MerchantSettlementPolicy` finally has a write path, which closes the last thing
**D24** left open. The table has existed since the `settlementInterval` integer
was retired, the settlement enqueuer and runner read it, and
`auditTrailExtension` covers it — but the only writer in the tree was
`registerMerchant`, creating the default `FOLLOW_UPSTREAM` row on `'*'` and
never coming back. A merchant's terms were therefore fixed at registration,
which left `INSTANT`, `FIXED_DELAY` and `SCHEDULED` unreachable in production
however the contract was written.

**It is deliberately not under `/super-admin`.** The routes are `POST` / `GET
/merchant/:merchantId/settlement-policy`, beside the fee and shareholder writes
in `ConfigMerchantController`, because per-merchant commercial terms are an
ADMIN's job — the same reasoning that puts `MerchantFee` there. Upstream
settlement *windows* stay in super-admin: those are partner-wide and describe
someone else's schedule, not this merchant's deal.

**For the frontend:** your policy configuration page can come off its mock. Rows
63–64 in §2.8 have the contract; the full write-up is **D32**.

---

## Update — 2026-11-11 frontend fix `bd0c56f` (second pass, same day)

Frontend fixed D31, found earlier the same day in the pass below, in `bd0c56f` (committed and pushed to `main`). Backend is still `28aa7ec`; `origin/dev` has no newer commits, and `apps/dashboard` and `docs/batch/*` are unchanged since `96a15dd`. Checked against `ConfigMerchantService` and the mock:

- ✅ **Bug 1 (dropped `D` rows) fixed.** `handleDeleteAgent` now carries every existing `D` row through untouched, adding only the newly-deleted one, instead of rebuilding from "not this id and not already `D`" — the change that was silently dropping any row deleted earlier in the session.
- ✅ **Bug 2 (resurrection on add) fixed.** `handleAddAgent` now only removes the target id from the deleted set and resplits `live + the new row`, instead of mapping every row (including `D` rows) to `U`.
- ✅ **Last-shareholder guard added.** The delete button on the last live row is now disabled, since deleting it would make the total 0, which both sides refuse.
- Verified in the browser against the mock: deleting two persisted shareholders in one session now leaves exactly one survivor at 100%, confirmed to hold through save and a full page reload. Adding a different new agent after a delete no longer resurrects the deleted one; deliberately re-adding it afterward correctly brings it back, split evenly among all live agents.

Both components (`config-merchant-agent/index.tsx`, `merchant/components/merchant-detail-agent.tsx`) were updated identically. The commit also adds the locale key `merchant.agentConfig.cannotDeleteLastShareholder` (`en-US`/`id-ID`), used as the disabled button's tooltip, and updates `new-task.md`. See D31's write-up for the before/after.

Re-checked on the backend side, so the fix holds against the real API and not only the mock:

- **`I` on a previously saved agent is safe.** `upsertAgentShareholder()` treats `I` and `U` identically (`agentShareholder.upsert`), so a deliberate re-add sent as `I` updates the existing row. The mock's `upsertMerchantAgentShareholders()` does the same.
- **No stale `D` row can be resent.** The backend's `D` is a strict `agentShareholder.delete`, which fails on a row that no longer exists. The frontend only emits `D` for an agent in the loaded snapshot (`agentsDataSourceOriginal`). A successful save invalidates `["config", "merchant"]`, and the refetch rebuilds both the working set and the snapshot, so a second save never repeats an earlier `D`.
- **Total.** With A 50 / B 25 / C 25, deleting C and then B now submits `A U 100, C D, B D`. That totals 100 and deletes both rows, so the stored total is 100.
- **Typecheck.** A `pnpm typecheck` re-run on `bd0c56f` is clean.

**Still open on the frontend side after this push:**

- No frontend-actionable defect remains.
- D29 part 1, the hardcoded `"password123"`, still waits on a product decision.
- The five optional super-admin screens (§2.7) have not been started. The settlement-window screen (row 61) is recommended before go-live.
- D31's backend question, whether shareholders can be cleared to none, has no answer yet. The frontend now blocks it on its side.

---

## Update — 2026-11-11 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `28aa7ec` against frontend `b77c1af`. **`apps/dashboard` and `docs/batch/*` have no changes** since `96a15dd`, so no request or response shape the frontend uses has moved.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `5c7ffad` | The four seeded settlement windows (MotionPay ×2, Teleanjar ×2) move from the engine tier to the **dev** tier, and `transaction-engine.seed.ts` is deleted | **No code impact, but it matters operationally.** A production database now starts with **no** `UpstreamSettlementWindow` rows for any partner, not just Jatelindo. Every new merchant gets the default `FOLLOW_UPSTREAM` policy (D24), and that policy cannot resolve until the partner's windows are posted through `POST /super-admin/settlement-window` (row 61). This raises the value of the optional settlement-window screen; without it, go-live needs raw API calls per partner |
| `ddd0daa` | `apps/uat-local/test/upstream.spec.ts` covers the settlement-window API end to end | Gives the frontend authoritative examples; rows 61/62 now carry the details below |
| `d6f97c0` | Doc: §8 and D26 corrected for the seed move | — |
| `06803e8` | Doc: the 2026-11-10 frontend-side blocks below, committed | — |

The UAT spec pins down these settlement-window details for a future screen:

- **POST is an upsert on the natural key `(providerName, paymentMethodName, label, effectiveFrom)`.** Re-posting the same key with new times corrects that row in place. A schedule change from a new date is a new row with a new `effectiveFrom`, optionally closing the old one with `effectiveTo`.
- **Rejections and their keys:**
  - `[]` → 400.
  - A duplicate natural key within one request → 400 `Duplicate settlement window`.
  - A provider that is not activated → 422 `[0].providerName` "is not configured".
  - `businessDaysOnly: true` → 422 `[0].businessDaysOnly`.
  - A window longer than 24 hours → 422 `[0].windowStartDayOffset` (e.g. "30 hours").
  - `effectiveTo` not after `effectiveFrom` → 422 `[0].effectiveTo`.
  - An overlap → 422 `[0].label`, either "already stored" (against a stored row, typically a mistyped label) or "also in this request".
  - `"24:00"`, a malformed label, an offset other than −1/0, and a `settlementOffset` over 31 are all DTO-shape 422s.
  - A refused batch writes nothing.
- **GET rows** carry:
  - `id`;
  - `timezone` (`"Asia/Jakarta"`);
  - `businessDaysOnly`;
  - `effectiveFrom`, as `+07:00` ISO;
  - `effectiveTo`;
  - `deletedAt`;
  - the derived strings `window` (`"18:00 (D-1) - 12:00"`, `"00:00 - 00:00"` for a full day) and `releases` (`"H+1 15:00"`; `"H+3 end of day"` when `settlementTime` is `null`).

**Frontend `e2a2073..b77c1af`.** `b77c1af` fixes D30 and both follow-ups from the last pass. `c4bfdaa` only updates `new-task.md`. Checked against `ConfigMerchantService`:

- ✅ **D30 payload and total.** `selectedAgents` now sends every shareholder in local state, mapping `N` → `U`. A new `splitEvenly()` gives 4-decimal shares with the exact remainder on the last row. Manual edits store 4 decimals. The pre-submit check requires the non-`D` total to be exactly 100, compared in integer ten-thousandths. The mock's `POST merchant/:id/agent-shareholder` now applies the same rule and returns the real 400 shape.
- ✅ The fee-percentage inputs now have `max={100}`.
- ✅ The mock's DTO-shape 422s are now keyed by the bare field name of the first failing entry, matching the backend.

**New finding (D31): the rewritten delete/add handlers lose or resurrect deleted shareholders.** `handleDeleteAgent()` rebuilds local state from the non-`D` rows plus the row just deleted, so any **earlier** `D` row is dropped. A merchant with A 50 / B 25 / C 25 where C and then B are deleted submits `A U 100, B D`. The batch totals 100, so the backend accepts it, but C is never deleted, and the stored shares become A 100 + C 25 = 125%. The add handler has the mirror problem: it maps every row, `D` rows included, to `U`, so adding an agent after deleting one brings the deleted one back with a share. This affects both components. It is frontend-only to fix; see D31. *(Fixed later the same day in frontend `bd0c56f`; see the block above.)*

---

## Update — 2026-11-10 frontend push comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `96a15dd` (no new backend commits; `docs/batch/*` still unchanged since `9786271`) against frontend `e2a2073`, five commits past `f17e16c`. Each frontend fix was checked against the backend source, not just the commit message.

| Frontend commit | What it fixes | Checked against | Result |
|---|---|---|---|
| `5e07d26` | **D28.** Fee-config money/percentage fields are typed `string` on all five DTOs; edits are serialized at the API boundary (`formatFixedDecimals(x, 2)` for money, `(x, 4)` for percentages); reads convert with `Number()` and display percentages at 4 decimals. The mock now emits strings and 422s a JSON number | `money.decorator.ts` (`MONEY_PATTERN`, `percentagePattern(4)`), `upsert-merchant-fee.dto.ts` | ✅ The wire format now passes `@IsMoney()`/`@IsPercentage()`. `formatFixedDecimals` uses `useGrouping: false`, so no thousands separator reaches the pattern. Rows 21/22 → ✅ |
| `c4a0629` | **D29 part 2.** `createAgent()` sends `bankCode: agentData.bankCode` | `CreateAgentDto`, auth schema `bankCode VarChar(10)` | ✅ The hidden form field holds the catalogue code (e.g. `014`), so it fits the column. Row 6 keeps only the password issue |
| `e765b12` | **D25 read side.** `BaseFeeDto` gains `isActive`/`deletedAt`; the provider page has a Status column with an Active/Inactive filter; the merchant fee-config fallback list drops inactive fees | `BaseFeeDto` (`isActive`, `deletedAt` always `null` on `fee/config`) | ✅ Row 19 → ✅ |
| `2596f1e` | Mock only: merchant config is stored per merchant instead of regenerated on every GET | `ConfigMerchantService.findAllConfigByMerchantId` sort order | Nothing to check against the real backend |
| `e2a2073` | `new-task.md` only | — | — |

Three things this check turned up that the frontend commits did not cover:

- **New finding, pre-existing: agent-shareholder saves will often fail the backend's 100% rule (D30, row 23).** Now that the payload passes validation, saves reach `assertShareholderPercentagesTotal()`, which requires the **submitted batch's** non-`D` rows to sum to exactly `100`. The frontend breaks this in three ways. It sends only changed rows: unchanged rows are filtered out. Its auto-split and manual edits store 2 decimals, so three agents get `33.33` each, which sums to 99.99. And its own pre-check only rejects totals **over** 100, and rounds to 2 decimals before checking. The mock never checks the total, so the frontend's live test passed. Fix is frontend-only; see D30.
- **Correction to how this doc described array-body errors (§2.7 intro, D13).** A DTO-shape failure inside a `ParseDtoArrayPipe` body (wrong type, bad pattern) comes back as a 422 keyed by the **bare field name** of the first failing entry, e.g. `{"feeInternalFixed": "..."}`, with no row index. Nest's `ParseArrayPipe` validates entries with `Promise.all` (its default `stopAtFirstError`), and the inner `ValidationPipe` uses `validationExceptionFactory` directly. The `[i].field` keys only come from the service-level checks in `super-admin.service.ts` (unknown provider, unsupported transaction type, overlap, retire refusal). The frontend mock keys its new 422s `0.feeInternalFixed`, which matches neither form. Nothing reads `error.fields` yet, so nothing breaks today. The mock should match whenever a screen starts placing field errors.
- **Minor, frontend: the fee-percentage inputs on the merchant fee-config tab have `min={0}` but no `max={100}`**, so a typed `150` goes out as `"150.0000"` and comes back as a 422. The shareholder inputs already cap at 100.

Still open after this push: D29 part 1 (the hardcoded `"password123"`, which waits on a product decision), D30, and the five optional super-admin screens (§2.7). `docs/engine/named-principals.md` §7 still says `RolesGuard` is unregistered.

---

## Update — 2026-11-09 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `96a15dd` (22 commits past `7d9a6c3`) against frontend `f17e16c`. **The frontend has no code change since `f01cb07`**: `f17e16c` only commits `new-task.md`. `docs/batch/*` is unchanged since `9786271` (2026-11-03). D25–D27 below were written by the backend; this block records what they mean for the frontend, plus two frontend defects found while checking them. Neither defect was caused by this pull.

- **Nothing the frontend calls today broke.** Every new route sits under `/super-admin/*`, and the frontend has no caller for any of them, so D25's stricter `isActive` validation and D26's 500 fix change nothing on screen yet. They are listed as backend-first rows 54–62 in the new §2.7.
- **Role enforcement is live on three sites, so D3 is partly resolved.** `RolesGuard` is now registered: `register-merchant` is AGENT-only, `register-agent` is SUPER_ADMIN/ADMIN, and `/super-admin/*` is SUPER_ADMIN-only. SUPER_ADMIN passes every `@Roles()` as a wildcard. The frontend's route gating already matches (`/acc-management/create-merchant` → AGENT, `create-agent` → SUPER_ADMIN), and its ky error hook shows the 403 message as a toast. Every other endpoint is still authentication-only. D3's row is updated. `docs/engine/named-principals.md` §7 still says the guard is unregistered; that bullet is stale as of this pull.
- **`BaseFeeDto` gained `isActive`/`deletedAt` (row 19, D25). Frontend action needed.** The provider page (`src/pages/provider/index.tsx`) lists `GET fee/config` and shows a deactivated fee exactly like a live one. The merchant fee-config page also falls back to the whole `fee/config` list when a merchant has no config yet, so it can offer a deactivated fee for assignment.
- **New finding, pre-existing: the frontend's fee-config writes cannot pass validation (D28).** Rows 22/23 were marked ✅, but the frontend sends money and percentages as JSON numbers, and the backend has required decimal strings since `c978a16` (2026-08-11) with no implicit conversion. Every save on the merchant fee and agent-shareholder screens should therefore be a 422. The read side has the matching problem: the types say `number`, and `formatFixedDecimals()` turns a wire string into `"0.00"`.
- **New finding, pre-existing: dashboard registration of agents and merchants (D29).** Both calls hardcode `password: "password123"`, so every account created through the dashboard shares a password that ships in the JS bundle. `createAgent` also sends the bank's display name as `bankCode`; 60 of the 95 catalogue names are longer than the `VarChar(10)` column.
- **Screens that are now unblocked (optional):** base-fee admin, provider activate/retire, upstream settlement windows (the "future provider-settings screen" the frontend had parked for lack of an API), admin registration, and password reset. Reset matters most: it is the documented first step after go-live for `superadmin@pg.id`/`agentinternal@pg.id` (`named-principals.md`), and today it can only be done by a raw API call.

---

## Update — 2026-11-09 the settlement-window fix, and a provider can be created in production

One correction and one new pair of endpoints. The correction only matters if
you tried the endpoint announced on Friday.

- **`POST /super-admin/settlement-window` answered 500 to every request.**
  `effectiveFrom` was being deleted before the service saw it, so the handler
  threw on `undefined.toISOString()`. Nothing about the documented request shape
  was wrong — if you sent a valid payload and got a 500, that was us. The
  payload in **D26** now works exactly as written.
- **Same root cause as `isActive` in D25**, one decorator along. Both validation
  pipes run `whitelist: true`, which deletes any property carrying no
  class-validator decorator; `@ApiProperty` is Swagger and `@Transform` is
  class-transformer, and neither counts. Worth knowing as a shape of bug: a
  field you sent is accepted, the response says success, and the value simply
  never arrives. It is now guarded inside the date decorator rather than left to
  each field.

- **`BaseFeeDto` gains `isActive` and `deletedAt`** — additive, nothing
  removed or renamed, and it reaches **three** endpoints:
  `GET /super-admin/base-fee`, `GET /fee/config` and the `baseFeeConfig` inside
  `GET merchant/:merchantId/config`. The one that matters is `/fee/config`: it
  filters only `deletedAt`, so it has always listed **deactivated** fees
  indistinguishably from live ones — which meant the `isActive` switch repaired
  in **D25** had no visible effect through any endpoint at all. It does now. See
  **D25**.
- **Three new endpoints under `/super-admin/provider`** — `POST` to activate a
  partner, `POST provider/retire` to take one out of circulation, `GET` to read
  both states — and the first of them is the reason D25's and D26's endpoints
  work at all outside development. See **D27**. Nothing for you to change
  today; there is a screen worth building when the fee-config screens get a
  sibling.

Backend-only otherwise (`docs/uat` refresh, Teleanjar's windows into the
transaction engine seed). Nothing else reaches your side.

---

## Update — 2026-11-06 base fee and settlement-window APIs, and the config seed loses its engine tier

Backend-only commits (`e0870db`, `41ed637`, `18ee3dc`, `3a776b2`). One item
reaches your side and it is a request-shape change, not a response one — see
**D25** below. **D26** is new surface, nothing breaking.

- **`POST /super-admin/base-fee` now requires `isActive` as a real JSON boolean.**
  It was being discarded before it reached the service, so a create always stored
  `true` and an update could never switch a fee off. Sending it as a string, or
  omitting it, is now a 422. This is the only change that needs anything from you.
- **`GET merchant/:merchantId/config` percentages are no longer rounded.** A
  `Decimal(8, 4)` rate was passing through `.toFixed(2)` first, so `0.7250`
  arrived as `0.7300`. Display-only, no shape change, but if you cached or
  snapshotted those values they will differ now — in the direction of being right.
- **Two new super-admin endpoints**, listed in D25. `GET /fee/config` is unchanged
  and remains the operational read.
- **Two more super-admin endpoints for upstream settlement windows** — when
  each partner closes a transaction window and releases our money. See **D26**.
  Nothing to change; this is a screen you can build when it is wanted.
- **All config engine data now arrives from migrations**, not the seed —
  §8 rewritten. Nothing frontend-visible; it means a fresh database is usable
  after `migrate deploy` with no seed step.

---

## Update — 2026-11-05 frontend push (second pass, same day)

Frontend pushed two commits (`457c199..f01cb07`, backend unchanged at `7d9a6c3`) closing out the frontend half of the findings from the first pass below.

- **Balance Step 12 is now fully complete on both sides.** Commit `f01cb07` rewrites `balance.type.ts` to the wire-string `balanceActive`/`balancePending`/`balanceReserved` shape keyed by `agentId`/`merchantId`, exactly matching all five routes, and propagates it through every consumer (home balance cards, merchant/agent lists and detail pages, withdrawal balance display). Rows 24-28 in §2.3 updated below — no frontend action remains on any of them.
- **The "admin profit view" gap is closed.** The same commit adds a `ProfitOverview` card on Home (admin-only), reusing row 24's existing query to show Settled/Unsettled/Reserved/Total, as the design docs asked for. D22's remaining open item is now backend-only: the manual-adjustment write endpoint.
- **The stale `SETTLEMENT_PURCHASE` enum is removed from the frontend** (commit `1ad92ba`), matching the backend's Step 15 removal — nothing left referencing it on either side.
- **`POST settlement/settle`'s no-op stub no longer presents as a real success.** The unsettled page's "Settle" action (row 48) now shows a warning toast stating plainly this is a test action and no balances moved, instead of a misleading success message. The stub itself is unchanged — still backend work whenever that's prioritized.

---

## Update — 2026-11-05 post-pull comparison

Compared backend `apps/dashboard` + `docs/batch/*` against backend commit `7d9a6c3` (14 commits past `503a602`); frontend unchanged at `457c199`. Full detail in D22's new 2026-11-05 dated update below.

- **The agent-balance holder-type bug flagged in the last two passes is fixed** (`b93f9b8`) — `checkBalanceAgent()` now correctly filters `holderType: AGENT`. Row 28 updated in §2.2; no longer a backend blocker for the frontend's balance-alignment work.
- **A new `apps/uat-local` app and test-harness commits landed** (health probes, a Jatelindo DI cleanup, `apps/transaction` terminology fixes). Checked each one specifically: none changes a dashboard route, DTO, or response shape. No inventory changes from this.
- **The "admin profit view" the design docs describe already has a data endpoint** — `GET balance/aggregate/internal` (row 24) already returns the pending-vs-settled shape asked for; what's missing is a frontend screen and real role enforcement (D3, not a new gap). Manual adjustment itself is still fully unbuilt.
- **New context, no frontend task**: the backend's own `docs/batch` audit found that commit `503a602` made settlement trust webhook callback bodies without re-verifying with the provider, and that Step 15's legacy-table drop shipped ahead of its own stated safety gate (worked out safely by luck, not by the gate being satisfied). Both are backend-internal risk notes, recorded under D22 for visibility.

---

## Update — 2026-11-02 post-pull comparison

Compared backend `apps/dashboard`, all five `docs/batch/` guides, and frontend commit `457c199` against backend commit `503a602` (current dashboard DTO state includes the D19 fix in `050ee0b`). The current task list is `PG-Dashboard/new-task.md`; its opening section separates completed, partial, and remaining work. The detailed notes below are retained as history.

- **D18/D19/D23/D24 frontend contract changes are complete.** Frontend commit `b3f7efc` aligns transaction and settlement types, tables, and exports with the canonical transaction DTOs; top-up metadata and dashboard `reconciliationAt` references are removed. Merchant create/detail no longer uses the deleted interval fields. The separate reconciliation module keeps its separate contract.
- **Backend commit `503a602` changes webhook handling only.** Purchase/disbursement webhook services now use callback payload statuses directly rather than confirming status with the provider. It adds no dashboard route or request/response shape change, so there is no direct frontend DTO task from this commit.
- **Balance Step 12 is partial across the stack.** Backend reads now use `BalanceSnapshot` and return `balanceReserved`; frontend balance types still omit that field and model the money values/holder IDs differently. The frontend screens still show active/pending only. The agent detail query still filters `holderType: MERCHANT`, so fix that backend defect before relying on agent balances. Admin profit/adjustment endpoints and run/batch read routes do not exist yet.
- **Settlement Steps 10–11 are live; Step 15 cleanup is complete.** The implementation guide's status table still calls Step 15 planned, which is stale relative to commit `409adcc` and the merged Prisma schema. Steps 13–14 remain roadmap items without frontend-facing contracts.
- **Remaining current frontend tasks:** remove the stale `SETTLEMENT_PURCHASE` enum; stop presenting `POST settlement/settle` as a successful real operation (it remains a no-op); keep the settlement-policy screen mock-backed until dashboard policy routes exist; and defer run/batch history and export/comparison UI until those APIs are specified.
- **Withdrawal read alignment is complete; write behavior is not.** The listing now uses the backend response names. The dashboard still has no withdrawal create route, and approve/reject remain stubs that ignore `approvalMethod`.

---

## Update — 2026-10-27 frontend task 8 complete

The frontend has now completed the requested transaction read-model follow-up against the current `apps/dashboard` DTOs:

- **8a / D18:** the internal balance provider filter is hidden, the `providerName` query parameter was removed from the balance API/query hook, and the provider dropdown lookup wiring was removed. The endpoint is house-wide and does not accept provider filtering.
- **8b:** purchase, top-up, disbursement, withdrawal, and settlement response types now follow their backend DTOs. Transaction and settlement tables/exports no longer reference `reconciliationAt`; metadata is not rendered in transaction UI. Metadata remains in response types only for backend DTOs that still return it. Withdrawal reads now use `paymentMethodName`, `accountHolderName`, `accountNumber`, and `bankCode`.
- **D18 is closed for this frontend cleanup.** Withdrawal create/approval request behavior remains a separate contract item and is not implied by the read DTO alignment.

The 2026-10-27 entry is historical; use the 2026-11-02 status above and `PG-Dashboard/new-task.md` for current work.

---
## Update — 2026-10-26 post-pull comparison

Compared the latest dashboard source and DTOs with the frontend and all five files under `docs/batch/`. Commits `2bef704`, `aaef4c2`, and `409adcc` implement cleanup after settlement and update the dashboard reads.

- **Step 15 cleanup landed.** The legacy balance-log tables, reconciliation columns, merchant settlement interval columns, provider reconciliation-time columns, and `SETTLEMENT_PURCHASE` enum value were removed by migrations. Dashboard DTOs dropped `reconciliationAt`; config responses dropped `settlementInterval`/`lastSettlementAt`.
- **Dashboard Step 12 is partially delivered.** `BalanceService` now reads and aggregates `BalanceSnapshot` and all balance responses add `balanceReserved`. Admin profit and manual adjustment/history endpoints/screens, plus run/batch read APIs, are still absent. Update the frontend for `balanceReserved` and the removed response fields.
- **Backend defect to fix:** `checkBalanceAgent()` in `apps/dashboard/src/modules/balance/balance.service.ts` filters `BalanceSnapshot` with `BalanceHolderTypeEnum.MERCHANT`, so per-agent balances can return the wrong holder's rows. It should use the agent holder type.
- **D15 is resolved** by aggregating snapshot buckets; there is no transaction-type filter to diverge between aggregate and per-holder balances. **D22 is partially resolved:** balance reads migrated, but the agent filter defect and deferred balance writes/admin features remain.
- **D24 is resolved.** Backend interval fields were removed from the legacy GET DTOs in this pull; frontend creation had already stopped sending `settlementInterval`.
- **Transaction listing contract changed:** `reconciliationAt` was removed from purchase, top-up, disbursement, and withdrawal DTOs. The frontend still declares/renders it in its corresponding transaction and legacy settlement views. The separate reconciliation module remains out of scope; check its own service contract independently.
- **The frontend's `SETTLEMENT_PURCHASE` enum is stale** after the backend removed that value. The `EWALLET` mock split remains fixed.
- The older manual `POST /settlement/settle` is still a no-op stub, while the frontend still presents a success message. Scheduled settlement Steps 10–11 remain live. The new run/batch records still have no dashboard read routes.
- The merchant policy UI remains mock-backed pending a real dashboard controller. D3 authorization enforcement and D19 reference-field mapping remain open. D18 frontend cleanup is complete; D21 remains open only for withdrawal create/approval request behavior.

The current actionable frontend list is in `PG-Dashboard/new-task.md` (2026-10-26 post-pull). The implementation guide's Steps 13–14 remain planned; its Step 15 status should be read as complete from this pull, and Step 12 as partial rather than wholly unstarted.

---
## 1. Ground rules

| Rule | Decision |
|---|---|
| HTTP adapter | **Express** (`NestFactory.create(AppModule)` — no FastifyAdapter), same as legacy |
| Validation | **class-validator + class-transformer**, same as legacy — *not* TypeBox/Ajv |
| Inter-service calls | **None.** Dashboard's Prisma client spans `auth` + `config` + `transaction` schemas, so everything is a direct module/service call. No TCP clients, no `MicroserviceModule`. Where the dashboard must do exactly what another app does, it imports that app's pure code by path instead of calling it: `apps/settlement/src/policy` (B18, B8's Settle) and `apps/transaction/src/upstream/stored-callback.ts`, the provider callback mappers (B9's Resend Callback) |
| DB access | `PrismaMaster` for writes, `PrismaSlave` for reads — injected via `PRISMA_MASTER_PROVIDER_KEY` / `PRISMA_SLAVE_PROVIDER_KEY` from `@app/prisma` |
| Module layout | One folder per domain module under `apps/dashboard/src/modules/<name>/` with `*.controller.ts`, `*.service.ts`, `*.module.ts`, `dto/` — mirroring legacy |
| Shared code | `apps/dashboard/src/shared/` — deliberately **not** promoted to `libs/`, because it's class-validator-based and would clash with the TypeBox conventions the transactional apps use |
| Date handling | App-local (`shared/helper/date.helper.ts`), **not** a shared lib. The transactional backends have to speak whatever date format each upstream provider / PJP mandates; the dashboard only ever serves the internal frontend, so it can assume one timezone |
| Authorization | **JWT only.** `@Roles()` and `@CheckPolicies()` are attached to every route but read by nothing yet — see D3 |
| Refactoring | Port behavior as-is. Anything that looks like a real bug gets flagged in this doc and raised before changing it |

### Why shared code stays app-local

`libs/` is currently TypeBox/Ajv territory (`libs/microservice`), used by auth/config/transaction. Dashboard's `ResponseDto`, pagination, exception filters, and DTO decorators are class-validator/class-transformer based. Putting both idioms in `libs/` would mean every app pulls in both validation stacks. Dashboard keeps its own `shared/` folder; if a second Express-style app ever appears, that's the moment to promote it.

---

## 2. Endpoint inventory

> **Roles, 2026-11-30.** The **Role** column in the tables below records each route's *intended* roles as first written, much of it from legacy. What is enforced now is in D9: every route carries a named role list from `apps/dashboard/src/auth/auth.constant.ts`, and reads are scoped to the caller by `CallerScopeService`. Where the two disagree, D9 is current.

The frontend calls 41 endpoints across 4 legacy services. Three (reconciliation) are out of scope per D5, leaving **38 in scope**, collapsing into one dashboard app. Legacy base URLs per the frontend's `.env`:

- `kyAuth` → `/auth/api/v1`
- `kyConfig` → `/config/api/v2` ← note: **v2**, everything else is v1
- `kyTransaction` → `/transaction/api/v1`
- `kyProvider` → `/settlerecon/api/v1`

After migration all four collapse to a single dashboard base URL. **This is a frontend change**: the four `ky` instances in `src/utils/ky/` become one. Flagged for the frontend developer.

> **Verification pass (2026-08-25, `dev` branch).** Cross-checked every row below against the real controllers in `apps/dashboard/src/**/*.controller.ts` and the frontend's actual API layer at `C:\Users\USER\Documents\programming_folder\web dev\PG-Dashboard\src\api\*.api.ts` (the frontend source-of-truth path above, `C:\prelion\pg\PG-Dashboard`, is stale — that's not where the checked-out frontend lives). Two new columns were added: **Status** (does the backend route exist, and does it actually match what the frontend calls) and **Role** (which frontend-authenticated persona actually reaches this call, read from each page's `roles:` route metadata in `src/router/routes/modules/*.ts` — client-side menu/route gating only, **not** server enforcement; per D3 the backend still enforces authentication only — `RolesGuard` is not registered as an `APP_GUARD` in `app.module.ts` — so today any authenticated role can call any endpoint regardless of what's shown here).
>
> This pass also turned up **10 endpoints the frontend calls that were missing from this inventory entirely** — not "not yet ported," but never counted. They're appended to their category tables below, numbered 39–48, so the existing 1–38 numbering (referenced elsewhere in this doc) doesn't shift.
>
> **Update (2026-08-26): the three issues flagged below on 2026-08-25 are now fixed on the frontend.** Re-verified by re-reading the current frontend source and its git log (`b9475b4`, `42e086a`, `0efd1b6`, `2df39fa`, plus a run of smaller fixes in between) — kept here for history rather than deleted, since all three were live bugs at the time this doc was written:
>
> - **Role rename, was 🔴 blocking every admin login.** `ROLE` (shared at `libs/microservice/src/microservice.enum.ts`) renamed `ADMIN_SUPER`→`SUPER_ADMIN` and collapsed `ADMIN_AGENT`/`ADMIN_MERCHANT`/`ADMIN_ROLE_PERMISSION` into one `ADMIN`, but the frontend's `AuthGuard` had `"ADMIN_SUPER"` hardcoded for its role re-check and every route file gated on it — no admin-type account could stay logged in. **Fixed** (commit `0efd1b6`): the guard (`src/router/guard/auth.guard.tsx`) now calls the previously-unused `POST auth-info` endpoint via a new `getAuthInfo()` (`src/api/auth.api.ts`) and compares the raw server-side role string directly, instead of guessing one from `/user/profile`'s shape — a more robust fix than a literal string swap, since it no longer hardcodes any role name at all. Every `roles: [...]` array under `src/router/routes/modules/*.ts` was also updated to `SUPER_ADMIN` (confirmed by grepping all of them). See the frontend's own findings doc, §0, for the fix write-up.
> - **Config base URL, was disagreeing with itself.** `.env`/`.env.development`/`.env.production` disagreed on config-service's version (v1 vs v2) and its URL prefix generally. **Fixed** (commit `42e086a`): all four `VITE_API_*` vars now point at one identical collapsed base URL per environment (e.g. `https://api.manapay.id/api/v1` in `.env`/`.env.production`) — exactly the "four `ky` instances become one" change this doc asked for above.
> - **Merchant-signature path mismatch (rows 15, 16, 39).** Fixed the same way — see the note under §2.1 rather than repeating it here.
>
> **Update (2026-08-26, second entry): rows 39–48 now have real controllers, modules, and DTOs in `apps/dashboard`.** Per request, scaffolding was added for all 10 previously-🆕 endpoints so the frontend can integrate against a real response shape today. Row 39 (`merchant-signature/status`) is a genuine read — trivial, no money involved, so it's wired up for real. The other nine (rows 40–48 — withdraw approve/reject, the purchase/disbursement callback trio each, and settlement/settle) are **stubs**: the route, validation, and response envelope are real, but the handler body is a no-op that reports success without writing anything. Marked 🟡 **Stubbed** below, distinct from ✅ Matches (fully correct) and 🆕 New (nothing exists). **Rows 31, 32, 33, 35 were deliberately left alone** — those are gated on the D17 balance-ledger decision, which is explicitly yours to make (§5), not a "just wire it up" gap like 39–48 were; stubbing them would have jumped ahead of that decision.
>
> **Update (2026-10-01): frontend `.env` compared against `apps/dashboard`, full endpoint re-check.** The frontend's root `.env` (`VITE_API_AUTH`/`CONFIG`/`TRANSACTION`/`PROVIDER`) now collapses all four services to one identical base URL (`https://api.manapay.id/api/v1`), matching the backend's single `app.setGlobalPrefix()` prefix — no routing mismatch, nothing further needed there; the "four `ky` instances become one" note two paragraphs up is still the only outstanding frontend change on that front, and it's cosmetic (one shared client vs. four pointed at the same place), not a functional gap. Re-diffed the frontend's `src/api/*.ts` against this inventory via `git log` since the last pass and re-grepped every `apps/dashboard/src/**/*.controller.ts` route: **no endpoint the frontend calls is missing from this table, and no backend route is undocumented.** The one real finding this pass is **not** a missing or unfinished *endpoint* — it's that five already-"✅ Matches" rows (24–28) are wired up correctly end-to-end but read from tables nothing in the codebase writes to, so they're correct and dead at the same time. See the new D22 in §5, and the per-row notes in §2.3.
>
> **Update (2026-10-12): re-checked after pulling new `dev` commits (12 on the backend, none on the frontend).** `apps/dashboard` itself has **zero** file changes in this range — every backend commit since 2026-10-01 touched `apps/transaction` and shared `libs/` instead (a new Jatelindo bank-transfer rail, disbursement internals, and the balance library). No endpoint routes moved and nothing new needs adding to this inventory. But one of those `apps/transaction`/schema changes **breaks two already-inventoried endpoints that `apps/dashboard` never got updated for**: rows 34 and 36 now point at columns a migration renamed/dropped nine days ago. That's not a new endpoint gap, it's an existing ✅-rated contract about to start failing — see the new **D23** in §5 (urgent), and the row-34/row-36 notes in §2.3. Also updated: D21 (the transaction-app schema quietly grew real bank/USDT discrimination for withdrawals, narrowing but not closing that decision) and D22 (the balance library's transaction-client guard had a bug that's now fixed, and the dev seeder is its first caller — but only for fixtures, still zero production callers).
>
> **Update (2026-10-13): re-checked after pulling 4 more `dev` commits, and the picture moved a lot.** Still zero hand-written changes under `apps/dashboard/src` — but its generated Prisma client got regenerated as a side effect of an unrelated `auth`/`Role` migration, which **fixes D23's crash risk for free**: row 34 is fully clear again, row 36 is downgraded from "will 500" to a D19-style silently-blank set of 4 fields. Separately, and far bigger: **D17 is fixed, and the balance-ledger library from D22 now has real, live callers.** `apps/transaction`'s purchase and disbursement webhooks now post actual balance movements — verified against fixtures and cross-checked by a new nightly integrity job. This closes D17 outright (moved to Settled in §5) and substantially narrows D22, but with a sharper edge than "progress": `apps/dashboard`'s own balance module (rows 24–28) reads three tables that this change confirms, a second time, nothing will ever write to again — the live ledger has fully and permanently moved to `BalanceSnapshot`. Those rows don't get fixed by anyone finishing D17; they need `apps/dashboard` itself ported to read the new model. Full detail in the updated D17, D22, and D23 write-ups in §5. Also noted: a new, currently-empty `apps/settlement` app scaffold was added — no routes, no effect on this inventory yet.
>
> **Update (2026-10-19): re-checked after pulling 16 more `dev` commits.** This pass found the backend had already written its own entry for the one thing that actually changed — **D24**, added directly by the backend (commit `3b47db3`), covering the move from a `settlementInterval` integer to a `MerchantSettlementPolicy` model. It's thorough and written for this doc's audience already; nothing to redo there. What this pass added: confirmed D24's "frontend, now — the only thing that is actually broken" items are both still true against current frontend source — `src/api/merchant.api.ts` still sends `settlementInterval` on merchant creation (now silently discarded), and `src/pages/merchant/index.tsx` still renders it back from `GET merchant/:id/interval`/`:id/config`, which return the meaningless DB default for any merchant created from 2026-10-16 on. Cross-referenced this onto rows 5, 20, and 21 in §2.1/§2.2, which D24 itself didn't touch. Also confirmed via `git log` that zero commits touched `apps/dashboard` since D24 was written — its content is still accurate today, not stale. Separately, the new `apps/settlement` app gained real functionality this round (schema, run/batch claiming, attribution fixes) — still no routes this dashboard or frontend calls, so no inventory changes from that, but it's the subsystem D24 depends on and worth knowing it's no longer just a scaffold.
>
> **Second pass the same day, 2026-10-19: read `docs/batch/*` as reference material, at the user's request.** No code changed between the two passes; this one is purely about using the backend's own internal design docs (`balance-explained.md`, `settlement-explained.md`, `settlement-batching.md`, `settlement-batching-implementation.md`) to sharpen what's already tracked, rather than finding anything new in the repo. Two things worth the update: the implementation doc spells out D22's eventual fix in enough detail to record here — `balance.service.ts`'s `findFirst` becomes a `findUnique` on `BalanceSnapshot`, two new screens (admin profit view, manual adjustment) are planned for the same step, and a `BigInt`/`JSON.stringify` gotcha is called out for whoever builds it — and it states outright that this same change resolves D15 by construction, with no business decision left to make. Both entries updated in §5; no inventory or endpoint changes, since none of this is built yet.
>
> **Update (2026-10-21): D23 fixed, at the user's explicit request this time — not just found and tracked.** `WithdrawTransactionDto` and `DisbursementTransactionDto` (`apps/dashboard/src/modules/{withdraw,disbursement}/dto/`) now declare `accountHolderName`/`accountNumber`/`bankCode`, matching `schema.prisma`. No service-layer change was needed — both services spread the raw Prisma row into the DTO with no `select`, so renaming the DTO's fields to match the row was the entire fix. `recipientBankName` is dropped from the disbursement response rather than derived (the column itself is gone, not renamed, and nothing in `apps/dashboard` does a `bankCode`→name lookup today — building one is new scope, not this fix). `WithdrawTransactionDto` also gained the same three fields even though D23 never broke it, since the schema has had them nullable all along and nothing was exposing them — this doesn't close D21 (naming still doesn't match what the frontend sends/expects, and there's still no BANK-vs-USDT discriminator field), but the raw data D21 needs is visible in the API now. D23 moved to Settled in §5; rows 34/36 updated in §2.3. Verified with `npx tsc -p apps/dashboard/tsconfig.app.json --noEmit` — clean.
>
> **Update (2026-10-21), second change the same day: row 18's `common/div?div=BANK` fixed too, no open Decision for this one.** Not something previously tracked anywhere in this doc — found only because the user asked for a correlation check after making the change. `config.Bank` (seeded by `apps/config/prisma/seed/bank-engine.seed.ts`, mandatory production data) has always included four e-wallets (`DANA`/`GOPAY`/`OVO`/`SHOPEEPAY`) alongside the 91 real banks, with no column distinguishing them — so `?div=BANK` returned all 95 rows, e-wallets included, mislabeled as banks. `config-common.service.ts` now excludes them (`code: { notIn: EWalletEnum values }`) and a new `?div=EWALLET` returns just those four, using `libs/microservice`'s existing `EWalletEnum` as the comparator (its values are identical strings to the e-wallet rows' `Bank.code`, confirmed by reading the seed file — no translation layer needed).
>
> **Five frontend call sites get the correctness fix automatically, with no frontend change required**: `src/pages/acc-management/manage-agent/index.tsx`, `manage-merchant/index.tsx`, `src/pages/agent/index.tsx`, `src/pages/merchant/index.tsx` (all four: a bank-account-details field), and — the one worth calling out — `src/pages/transaction/withdrawal/index.tsx`'s bank-transfer withdrawal form, whose "select your bank" dropdown could previously show "DANA" or "GOPAY" as if they were banks. None of the five need updating; they already call `?div=BANK` and just receive cleaner data now. `?div=EWALLET` itself has no consumer yet — added for a stated future need, not wired to anything today.
>
> **No correlation to any existing Decision** — this wasn't D21's scope (D21 is about withdrawal field *naming*, not dropdown *contents*) and wasn't previously flagged anywhere in this doc. Worth a one-line cross-reference from D21 anyway, since both touch the withdrawal page's bank-selection UI, even though they're otherwise unrelated. Not tracked as its own Decision — nothing is pending from anyone, the fix is already live, and there's no open question for the user to weigh in on.

### 2.1 From auth-service → `modules/`

Two more columns since the last pass: **Issue & Responsible** (populated only where Status isn't a clean ✅ — states what's wrong and whether Frontend, Backend, or Both own the fix) and **Request Body / Requirement** (populated only for not-yet-built or mis-shaped endpoints — the request shape and behavior the backend needs to implement).

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 1 | POST | `login` | `auth` | `postLogin` | Public | ✅ Matches | — | — |
| 2 | GET | `permissions` | `permissions` | `getPermissionByAuthInfo`, `fetchPermissionAll` | Any authenticated (see D8) | ✅ Matches | **2026-12-03:** `GET permissions/me` exists (B17), the caller's own role's rows. **Frontend:** point `getPermissionByAuthInfo()` at it. This route becomes admin-only once that is done (D8) | — |
| 3 | GET | `permissions/:id` | `permissions` | `fetchPermissionById` | Any authenticated | ✅ Matches | — | — |
| 4 | GET | `user/profile` | `users` | `getUserProfile` | Any authenticated (own profile) | ✅ Matches. Since `4d1a0f8` (2026-11-13) the `agent` and `merchant` blocks also carry `bankCode` | None for the GET itself. **Updated 2026-11-24:** the edit-profile and change-password UI that used to hide behind "no such route exists" is live again, against the frontend's own mock - see rows 65-66 (new) | — |
| 5 | POST | `user/admin/register-merchant` | `users` | `createMerchant` | Backend `@Roles`: `MERCHANT_REGISTRAR_ROLES` = `SUPER_ADMIN`, `ADMIN` (2026-11-30; AGENT removed). Frontend route `/acc-management/create-merchant` grants the same two | ✅ **Fixed 2026-11-30** — frontend sends a real password (D29 part 1) and gates the route to `SUPER_ADMIN`/`ADMIN`; the backend now admits exactly those two | None. An AGENT gets a 403. No `AgentShareholder` row is written at registration any more; an admin adds shareholders on the merchant's shareholder tab. New merchants still receive the default `FOLLOW_UPSTREAM` policy (D24) | — (body unchanged; `password` is now a real value, not a hardcoded string) |
| 6 | POST | `user/admin/register-agent` | `users` | `createAgent` | Backend `@Roles`: `SUPER_ADMIN`, `ADMIN` (`AGENT_ADMIN_ROLES`). Frontend route `/acc-management/create-agent` grants `SUPER_ADMIN` and, since `ea57c4e` (2026-11-19), `ADMIN` | ⚠️ **Updated 2026-11-10** — `@Roles(SUPER_ADMIN, ADMIN)` is **enforced** (2026-11-09); `bankCode` fixed the same day (`c4a0629`). **D29 part 1 closed 2026-11-24:** the hardcoded password is gone too | **None.** `createAgent()` now sends a real password - typed by the admin or generated client-side (D29, closed). `bankCode` was fixed 2026-11-10. The `ADMIN`-role gap was closed 2026-11-19 (`ea57c4e`) | — (body is `CreateAgentDto`, already correct — no backend change needed) |
| 7 | GET | `agent-detail` | `agent-detail` | `getAgentList` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 8 | GET | `agent-detail/dropdown` | `agent-detail` | `getDropdownAgent` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 9 | GET | `agent-detail/:userId` | `agent-detail` | `getAgentById` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 10 | PATCH | `agent-detail/update/:userId` | `agent-detail` | `patchAgent` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 11 | GET | `merchant-detail` (page/size/businessName) | `merchant-detail` | `getMerchantList` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 12 | GET | `merchant-detail/dropdown` | `merchant-detail` | `getDropdownMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 13 | GET | `merchant-detail/:userId` | `merchant-detail` | `getMerchantById` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 14 | PATCH | `merchant-detail/update/:userId` | `merchant-detail` | `patchMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 15 | GET | `merchant-signature/generate-secret-key` | `merchant-signature` | `generateSecretKey` | `MERCHANT` (own record only — see note below) | ✅ Matches (fixed 2026-08-26 — see note below) | — | — |
| 16 | POST | `merchant-signature/register-webhook-url` | `merchant-signature` | `registerWebhookUrl` | `MERCHANT` (own record only) | ✅ Matches (fixed 2026-08-26) | — | — |
| 39 | GET | `merchant-signature/status` | *(none)* | `getMerchantSignatureStatus` | `MERCHANT` (own record only) | ✅ Matches (implemented 2026-08-26 — see note below) | — | — |
| 53 | PUT | `merchant-signature/allowed-ips` | *(none)* | `updateAllowedIps` | `MERCHANT` (own record only) | ✅ Matches (frontend caller added 2026-08-28 — see note below) | — | — |

> **Rows 15, 16, 39 — merchant-signature, fixed 2026-08-26.** As of the 2026-08-25 pass, the frontend called `generate-secret-key` and `register-webhook-url` with a `:merchantUserId` path segment the ported (id-less) backend controller didn't accept, and `getMerchantSignatureStatus` didn't exist on the backend under any path. **The frontend fixed its side** (commit `b9475b4`, "refactor: remove merchantUserId"): `merchant-signature.api.ts` now calls all three with no path param at all — `generate-secret-key`, `register-webhook-url`, and `status` (was `:merchantUserId/status`) — matching the backend's "acts on the caller's own record via the bearer token" design exactly, not just patched to the same URL shape.
>
> The reason this is *correct* rather than a workaround: the calling component, `MerchantApiIntegration` (`src/pages/merchant/components/merchant-detail-api-integrate.tsx`), no longer takes a `merchantUserId` prop either, and its own doc comment now states it's "only ever rendered for a MERCHANT-role session viewing their own detail page." Confirmed against the caller — `merchant-detail/index.tsx` renders the "Api Integrasi" tab containing this component only inside `...(isMerchant ? [...] : [])`, where `isMerchant = hasAccessByRoles([AccessControlRoles.merchant])` checks the *signed-in user's own* role, not the role of the merchant record being viewed. So the `SUPER_ADMIN`/`AGENT`-views-another-merchant's-signature scenario this doc previously worried about doesn't exist in the UI — that tab simply isn't shown to those roles — which is why the Role column above is `MERCHANT` only, not the three-role set every other merchant-detail-page row carries.
>
> Rows 15 and 16 are clean ✅ matches. Row 39's `GET status` route landed 2026-08-26 (`MerchantSignatureController.status()`, backed by `MerchantSignatureService.status()`) — a genuine implementation, not a stub: it's a plain read of the caller's own `MerchantSignature` row (`secretKeyRotatedAt` mapped onto the wire field `secretKeyGeneratedAt`, plus `payinUrl`/`payoutUrl`), no money or write path involved, so there was nothing left to "review later" about it.

> ### 🆕 Row 53 — `PUT merchant-signature/allowed-ips`, added 2026-08-28
>
> **This is the first endpoint here that the frontend does not yet call.** Everything else in this inventory was reverse-engineered from existing frontend calls; this one went backend-first, so the UI has to be built for it. Flagged prominently for that reason.
>
> **What it does.** Opt-in IP allowlisting for the merchant Public API (`api.manapay.id`, *not* the dashboard). A merchant lists the addresses their server calls from, and a request carrying a valid signature from anywhere else is rejected — so a leaked secret key stops being sufficient on its own.
>
> **`GET merchant-signature/status` (row 39) gained a field** to back the same screen without a second call:
>
> ```ts
> {
>   secretKeyGeneratedAt: string | null,
>   payinUrl: string | null,
>   payoutUrl: string | null,
>   allowedIps: string[],          // ← new, [] means unrestricted
> }
> ```
>
> **Request shape** — a full replace, not add/remove:
>
> ```ts
> PUT /merchant-signature/allowed-ips
> { "allowedIps": ["203.0.113.5", "198.51.100.0/24"] }   // max 20 entries
> ```
>
> Bare IPv4/IPv6 addresses or CIDR ranges. A malformed entry is a 422 naming the offending value. **An empty array removes the restriction entirely** and must stay offerable in the UI — it is the only way back for a merchant who has locked themselves out.
>
> Note the verb is **`PUT`**, unlike `register-webhook-url`'s `POST`. It replaces a collection wholesale, so `PUT` is the accurate verb; the older `POST` is a legacy carry-over, not a convention worth propagating. Returns the standard envelope with `ResponseStatus.UPDATED`.
>
> **Three things the UI should get right**, none of which the backend can enforce:
>
> 1. **This is the merchant's *server* egress IP, not their browser's.** The person configuring it is usually a developer on a laptop, while the API calls come from a production host. A field pre-filled with "your current IP" would be wrong far more often than right — which is also why the backend deliberately does *not* warn when the saved list excludes the caller's address. Static guidance beats a spurious warning here.
> 2. **Make the lockout consequence explicit.** Saving a wrong list does not break the dashboard — it is never IP-restricted — but it does break their live payment integration until corrected. Worth a confirmation step.
> 3. **Position it as optional.** Most merchants (toko kelontong, warung) are on dynamic consumer connections where pinning an address guarantees an outage. This is for merchants with stable hosting; the default of "unrestricted" is correct for everyone else, and the UI should not imply they are less secure for leaving it empty.
>
> **What a rejected request looks like** to the merchant, on the Public API (not this dashboard): `401` with `responseCode` `4010109`, message *"Request origin is not in this merchant IP allowlist"* — see [merchant-api-response-codes.md](merchant-api-response-codes.md).
>
> **Update (2026-08-28): frontend caller added, all three UI points addressed.** Commit `9d749a8` ("feat: add IP whitelist management to merchant API integration page") adds a card to `merchant-detail-api-integrate.tsx` alongside the existing webhook-configuration card: a text field + "Add" button builds up a list of tags (each removable via its `×`), and a "Confirm IP Whitelist" / "Update IP Whitelist" button (label switches on whether the caller already has a saved list) does the `PUT`, disabled whenever the draft matches what's already saved. Verified against every point this callout raised:
>
> - **Own-server-IP note** — the card's description and the new "IP Whitelist" section under the page's API docs both say outright this is the server's outbound IP, not the browser's, with no dynamic "your IP is X" prefill.
> - **Confirmation step** — saving opens a `Modal.confirm` spelling out that a wrong list breaks the live API integration, not the dashboard, before the request fires.
> - **Positioned as optional** — card title is "IP Whitelist (Optional)"; the docs say most merchants should leave it empty and don't imply reduced security for doing so.
> - **Empty stays offerable** — confirmed by driving it end-to-end (Playwright against the dev server): adding 2 entries → save → remove both → the button re-enables on the empty draft, the confirm dialog swaps to a "this removes all IP restrictions" message instead of the generic replace message, and the save round-trips to an empty `allowedIps` on refetch. This is the one hard requirement this callout called a "must," so it got the most scrutiny.
> - **Max 20 entries, full replace** — the frontend mirrors the backend's `MAX_ALLOWED_IPS = 20` bound client-side (blocks further "Add" clicks past it with a message) and always sends the entire draft array on save, never a partial add/remove.
>
> **One gap found doing this check, not specific to row 53 — fixed the same day.** A malformed entry's 422 (`ApiError.validationFailed`) puts the per-field message that actually names the offending value under `error.fields["allowedIps.N"]`, but the frontend's global `handleErrorResponse()` (`src/utils/ky/error-response.ts`) only ever read the top-level `message`/`errorMsg` — which for this error type was just the generic `"Request validation failed"`. **Fixed** (commit `b7578bf`, "fix: error handling show message fix"): `handleErrorResponse()` now checks `error.fields` first and, when present, joins every entry into one readable line (e.g. `"allowedIps.1: 203.0.113.zz is not a valid IP address or CIDR range"`) before falling back to the old prose message — and `ResponseErrorDto`/`ResponseDto.error` in `global.type.ts` were typed accordingly so `fields` is no longer read off an untyped blob. Confirmed by re-reading both files: this isn't scoped to row 53 either — the fix lives in the shared handler, so every class-validator 422 across the dashboard benefits, not just the IP allowlist.

### 2.2 From config-service

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 17 | GET | `agent/:agentId/merchants` | `agent` | `getAgentMerchants` | `SUPER_ADMIN` (agent detail page) | ✅ Matches | — | — |
| 18 | GET | `common/div?div=` | `common` | `getCommonByDiv` | Any authenticated — dropdown data (bank/provider/payment-method) reused across the create-agent, create-merchant, config-fee, provider and withdrawal pages | ✅ Matches, and **`?div=BANK` fixed 2026-10-21** — see the note below | — | — |
| 19 | GET | `fee/config` | `fee` | `getBaseFee` | `SUPER_ADMIN`, `MERCHANT` (provider page + config-fee) | ✅ **Updated 2026-11-10** — response gained `isActive` and `deletedAt` (always null here) and still lists deactivated fees (D25). The frontend handles both now (`e765b12`, `5e07d26`) | None. The frontend types `isActive`/`deletedAt`, shows a Status column with an Active/Inactive filter on the provider page, and drops inactive fees from the merchant fee-config fallback list. Money/percentage fields are typed as strings and displayed at 4 decimals (D28) | — |
| 20 | GET | `merchant/:merchantId/interval` | `merchant` | `getMerchantInterval` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` (merchant detail / create-merchant) | ❌ **Removed 2026-12-03 (B30).** Its shape was cleaned 2026-10-26, after which it returned only `{ userId }`; the frontend no longer calls it | No frontend task for the removed fields. Policy management is tracked separately under D24 and remains mock-backed. | — |
| 21 | GET | `merchant/:merchantId/config` | `merchant` | `getMerchantConfig` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` (merchant detail + config-fee) | ✅ **Updated 2026-11-10** — `settlementInterval`/`lastSettlementAt` removed (2026-10-26); percentages no longer rounded to 2 decimals (`18ee3dc`); `baseFeeConfig` gained `isActive`/`deletedAt` (constant here). The frontend reads all of it correctly since `5e07d26`/`e765b12` | None for this route. Money/percentages are read as strings, converted with `Number()` only for arithmetic, and percentages display at 4 decimals (D28). The real settlement-policy controller is still absent (D24) | — |
| 22 | POST | `merchant/:merchantId/provider` | `merchant` | `upsertMerchantFee` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Fixed 2026-11-10** (frontend `5e07d26`; input cap `b77c1af`) — route and payload both match | None. All four fee fields go out as decimal strings (money at 2 decimals, percentages at 4); see D28. Since `b77c1af` the two fee-percentage inputs cap at `max={100}`, matching `@IsPercentage()`'s 0–100 range | Array of `UpsertMerchantFeeDto { action, baseFeeId: number, feeInternalFixed: "1000.00", feeInternalPercentage: "0.7250", feeAgentFixed?: string \| null, feeAgentPercentage?: string \| null }` |
| 23 | POST | `merchant/:merchantId/agent-shareholder` | `merchant` | `upsertMerchantAgentShareholder` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Fixed 2026-11-11** — payload type (`5e07d26`, D28), the 100% total rule (`b77c1af`, D30), and the delete/add handlers' `D`-row handling (`bd0c56f`, D31) all match | None blocking. The full set is sent at 4 decimals, the total is checked exactly before submitting, every existing `D` row is carried through untouched on delete, the add handler no longer resurrects a deleted row, and the last live shareholder can't be deleted. See D30/D31. **Open question (backend):** an all-`D` batch is refused, so a merchant can't be cleared back to no shareholders (D31) | Array of `UpsertMerchantAgentShareholderDto { action, agentId: number, percentagePerAgent: "50.0000" }` |

### 2.3 From transaction-service

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 24 | GET | `balance/aggregate/internal` | `balance` | `getBalanceInternal` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` (home dashboard) | ✅ **Fully aligned 2026-11-05** — reads `BalanceSnapshot`, returns three buckets; frontend consumes `balanceReserved` and now shows an admin `ProfitOverview` card off this same query (commit `f01cb07`) | Provider filter removed (D18). See D22 | — |
| 25 | GET | `balance/aggregate/merchant` | `balance` | `getBalanceMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Fully aligned 2026-11-05** — sums merchant `BalanceSnapshot` by bucket; frontend reads and displays all three buckets (commit `f01cb07`) | See D22 | — |
| 26 | GET | `balance/aggregate/agent` | `balance` | `getBalanceAgent` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Fully aligned 2026-11-05** — sums agent `BalanceSnapshot` by bucket; frontend reads and displays all three buckets (commit `f01cb07`) | See D22 | — |
| 27 | GET | `balance/merchant/:merchantId` | `balance` | `getBalanceMerchantById` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` (merchant detail balance widget) | ✅ **Fully aligned 2026-11-05** — reads merchant `BalanceSnapshot` buckets; merchant detail/list views show all three, keyed on `merchantId` (commit `f01cb07`) | See D22 | — |
| 28 | GET | `balance/agent/:agentId` | `balance` | `getBalanceAgentById` | `SUPER_ADMIN` (agent detail balance widget) | ✅ **Fully aligned 2026-11-05** — holder-type bug fixed (`b93f9b8`); agent detail/list views show all three buckets, keyed on `agentId` (commit `f01cb07`) | See D22 | — |
| 29 | GET | `transactions/purchase` | `purchase` | `getTransactionPurchase` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Updated 2026-11-02** — canonical Prisma reference fields exposed; `reconciliationAt` removed | Frontend types, table, and CSV aligned in `b3f7efc`; see D19 | — |
| 30 | GET | `transactions/topup` | `topup` | `getTransactionTopUp` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Updated 2026-11-02** — only `systemReference`; no `metadata` or `reconciliationAt` | Frontend types/table/CSV aligned; D18/D19 complete | — |
| 31 | POST | `transactions/topup` | `topup` | `createTransactionTopUp` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30** (B4). MERCHANT only (`TOPUP_REQUESTER_ROLES`) | **Frontend:** send `nominal` as a string, and stop sending `receiptImage: "undefined"`. See the 2026-11-30 (second change) block | POST `transactions/topup`. Body `{ nominal: string, receiptImage?: string }`; `userId` is ignored. Writes a PENDING top-up for the caller's own merchant, with its fee rows. The fee is the merchant's INTERNAL / TRANSFERBANK / TOPUP fee, deducted from `nominal`; none configured is a 422 `FEE_NOT_CONFIGURED`. No money moves |
| 32 | POST | `transactions/topup/approve` | `topup` | `approveTransactionTopUp` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30** (B5). `TRANSACTION_OPERATOR_ROLES` | **Frontend:** show it on PENDING rows only; the FAILED row's approve answers 409 | POST `transactions/topup/approve`. Body `StatusTopUp = { topupId: number }`. PENDING → SUCCESS and a `TOPUP_APPROVED` movement in one transaction: the merchant's AVAILABLE gains `netNominal`, INTERNAL and the agents their cuts. Not PENDING is a 409, an unknown id a 404 |
| 33 | POST | `transactions/topup/reject` | `topup` | `rejectTransactionTopUp`, see D1, fixed 2026-08-26 | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30** (B5). `TRANSACTION_OPERATOR_ROLES` | **Frontend:** show it on PENDING rows only; the SUCCESS row's reject answers 409. D1's URL fix means the call itself needs no change | POST `transactions/topup/reject`. Body `StatusTopUp = { topupId: number }`. PENDING → CANCELLED, with no ledger write: a top-up moves no money until it is approved |
| 34 | GET | `transactions/withdraw` | `withdraw` | `getTransactionWithdrawal` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Updated 2026-11-02** — canonical references and nullable destination fields are exposed; `reconciliationAt` removed | Read-side DTO/table and USDT guard use backend names; create/approve/reject behavior remains open under D21 | — |
| 35 | POST | `transactions/withdraw` | `withdraw` | `createTransactionWithdrawal` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30** (B6), contract settled (D21). MERCHANT and AGENT (`WITHDRAW_REQUESTER_ROLES`) | **Frontend:** send the D21 body: `nominal` as a string, `paymentMethodName` instead of `withdrawMethod`, `bankCode` from the BANK dropdown's `name` instead of `bankName` | POST `transactions/withdraw`. Body `{ nominal: string, paymentMethodName: "TRANSFERBANK" \| "USDT", bankCode?, accountNumber?, accountHolderName? }`; the bank fields are TRANSFERBANK only, `bankCode` and `accountNumber` (`^\d{8,17}$`) required there. Writes a PENDING withdrawal for the caller and reserves `netNominal` (amount plus fees) with `BalanceService.reserve()` in the same transaction; short of AVAILABLE is a 422 and no row. A merchant's bank withdrawal pays its TRANSFERBANK / WITHDRAW fee; an agent's, or a USDT one, pays none |
| 36 | GET | `transactions/disbursement` | `disbursement` | `getTransactionDisbursement` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Updated 2026-11-02** — D23 destination fields and canonical references are exposed; `reconciliationAt` removed | Frontend type/table/CSV aligned; D19 and D23 complete | — |
| 40 | POST | `transactions/withdraw/approve` | *(none)* | `approveTransactionWithdrawal` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30 for `MANUAL`** (B7). `API` is refused (422 `NOT_IMPLEMENTED`), now B31 | **Frontend:** disable "Approve via API" on every row until B31 | POST `transactions/withdraw/approve`. Body `{ withdrawalId: number (a numeric string is accepted), approvalMethod: "API" \| "MANUAL" }`, `approvalMethod` required. `MANUAL`: PENDING → SUCCESS and `PAYOUT_COMPLETED`, which consumes the reservation and credits INTERNAL and the agents their cuts. Not PENDING is a 409; no reservation on the row is a 409 too |
| 41 | POST | `transactions/withdraw/reject` | *(none)* | `rejectTransactionWithdrawal` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-11-30** (B7). `TRANSACTION_OPERATOR_ROLES` | Nothing; the call works as it is | POST `transactions/withdraw/reject`. Body `{ withdrawalId }`. PENDING → CANCELLED and `PAYOUT_FAILED`, which returns the reservation to AVAILABLE. Not status only, as this row once said: B6 reserves on create, so a rejection has to give it back |
| 42 | POST | `transactions/purchase/resend-callback` | *(none)* | `resendPurchaseCallback` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-12-03 (B9).** Removed 2026-12-01 by mistake, restored. A stub since 2026-08-26 | **Frontend:** keep the button, on PENDING rows only, and show the answer's message | POST `transactions/purchase/resend-callback`. Body: `PurchaseCallbackAction = { purchaseId: string }`. Re-applies the provider's last logged callback to a PENDING purchase, as the live callback would: status, payment time, fee rows, `PAYIN_CAPTURED`, then the merchant's notification. MotionPay QRIS only; 409 unless PENDING; 422 `NO_STORED_CALLBACK`, `CALLBACK_NOT_REPLAYABLE`, `CALLBACK_NOT_FINAL`, `FEE_NOT_CONFIGURED`. See the 2026-12-03 (fifth change) block |
| 43 | POST | `transactions/purchase/refresh-status` | *(none)* | `refreshPurchaseStatus` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | 🟡 **422 `NOT_IMPLEMENTED` since 2026-12-01 (B9); built with B10.** A stub since 2026-08-26 | **Backend.** Same as row 42 | POST `transactions/purchase/refresh-status`. Body: `{ purchaseId: string }`. Requirement: re-poll the provider for this purchase's current status and update the row |
| 44 | POST | `transactions/purchase/notify-merchant` | *(none)* | `notifyPurchaseMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-12-01 (B9).** SUCCESS purchases only. A stub since 2026-08-26 | **Backend.** Same as row 42 | POST `transactions/purchase/notify-merchant`. Body: `{ purchaseId: string }`. Requirement: re-send this purchase's webhook to the merchant's registered `payinUrl` (see rows 16/39 for where that URL comes from) |
| 45 | POST | `transactions/disbursement/resend-callback` | *(none)* | `resendDisbursementCallback` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-12-03 (B9).** Removed 2026-12-01 by mistake, restored. A stub since 2026-08-26 | **Frontend:** same as row 42 | POST `transactions/disbursement/resend-callback`. Body: `DisbursementCallbackAction = { disbursementId: string }`. Re-applies the provider's last logged callback to a PENDING payout, as the live callback would: status, provider reference, `paidAt` on SUCCESS, the reservation consumed or returned, then the merchant's notification. MotionPay Transfer and Biller, Jatelindo, SBI; same answers as row 42 |
| 46 | POST | `transactions/disbursement/refresh-status` | *(none)* | `refreshDisbursementStatus` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | 🟡 **422 `NOT_IMPLEMENTED` since 2026-12-01 (B9); built with B10.** A stub since 2026-08-26 | **Backend.** Same as row 45 | POST `transactions/disbursement/refresh-status`. Body: `{ disbursementId: string }`. Requirement: re-poll the provider for this disbursement's current status |
| 47 | POST | `transactions/disbursement/notify-merchant` | *(none)* | `notifyDisbursementMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ **Built 2026-12-01 (B9).** Final payouts only. A stub since 2026-08-26 | **Backend.** Same as row 45 | POST `transactions/disbursement/notify-merchant`. Body: `{ disbursementId: string }`. Requirement: re-send this disbursement's webhook to the merchant's registered `payoutUrl` |

> **Rows 40–47, stubbed 2026-08-26.** All eight now have a real controller method, request DTO (with class-validator rules matching the frontend's existing types exactly), and response envelope in `apps/dashboard` — `WithdrawController`/`WithdrawService`, `PurchaseController`/`PurchaseService`, `DisbursementController`/`DisbursementService`. Each service method is a deliberate no-op (`void dto; return Promise.resolve();`, commented `TODO(backend)`): the controller returns `ResponseDto` with `UPDATED` (40/41, a real status transition once implemented) or `SUCCESS` (42–47, a triggered action) so the frontend can wire up its success/error handling against a real shape, but nothing is written to the database and no provider is called yet. Rows 40/41 (withdraw approve/reject) are confirmed wired to real, distinct buttons in `src/pages/transaction/withdrawal/index.tsx` (`useApproveWithdrawal`/`useRejectWithdrawal`) — clicking them now gets a success response instead of a 404, but the withdrawal's status won't actually change until that stub is replaced with real logic following the now-proven `@app/balance` pattern (D17 is fixed as of 2026-10-12; what's left here is implementation, not a blocked decision — see D22). Same caveat for the purchase/disbursement resend-callback / refresh-status / notify-merchant trio and their pages. Verified: `npm run build:dashboard` succeeds and `eslint` is clean on all five touched modules; every other endpoint in this doc is untouched.
>
> **Rows 42–48, 2026-12-01: decided (B8, B9).** Rows 44 and 47 (notify merchant) are built, rows 43 and 46 (refresh status) answer 422 until B10, and rows 42, 45 and 48 (resend callback, settle) are removed. The roles columns above are the frontend's, from 2026-08-26; the backend's are in D9. See the 2026-12-01 (B8, B9) block at the top.
>
> **Rows 42, 45 and 48, 2026-12-03: restored and built.** The 2026-12-01 removal was a mistake. Resend callback re-applies the provider's last logged callback, and settle queues runs under each merchant's policy. See the 2026-12-03 (fifth change) block at the top.
>
> **Rows 31–33, 35, 40, 41, 2026-11-30: built.** Top-up create, approve and reject and withdrawal create and reject now write rows and move balances, and withdrawal approve works for `MANUAL`. The two callouts above describe how they stood before. D21 is settled. See the 2026-11-30 (second change) block at the top for the contract, the fee rules and the frontend changes.
>
> **Rows 34, 35, 40 — withdraw also grew a bank/USDT split and a manual-approval mode on the frontend, 2026-09-11 — see D21.** None of it is live yet: row 34 keeps returning exactly what it always has (the new fields are simply absent — same silent-omission shape as D19, not a new failure mode), row 35 was never implemented so there's nothing to break, and row 40's stub ignores its body regardless of which fields are in it. Full detail, including the one open schema question, is in D21 (§5) rather than repeated here.

### 2.4 From settlerecon-service

Settlerecon's *provider integrations* (Inacash/PDN/Pakaidonk/Payhere/Zipay) stay out of scope. But settlement reads the **same `transaction` Postgres schema** dashboard already maps (verified: settlerecon's legacy `schema.prisma` declares `schemas = ["transaction"]`), so it is portable without touching provider code.

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 37 | GET | `settlement/settled` | `settlement` | `getSettleData` | `SUPER_ADMIN` (settlement page) | ✅ **Updated 2026-11-02** — uses purchase DTO with canonical references; `reconciliationAt` removed | Frontend type/table/CSV aligned. **2026-12-03 (B18):** an optional `batchId` narrows it to one settlement batch's purchases | — |
| 38 | GET | `settlement/unsettled` | `settlement` | `getUnsettleData` | `SUPER_ADMIN` | ✅ **Updated 2026-11-02** — uses purchase DTO with canonical references; `reconciliationAt` removed | Read UI aligned. Paired `POST settlement/settle` (row 48) is real since 2026-12-03 (B8); the frontend's "test action" warning (2026-11-05, commit `1ad92ba`) should give way to the answer's message | — |
| 48 | POST | `settlement/settle` | *(none)* | `settleUnsettledData` | `SUPER_ADMIN` | ✅ **Built 2026-12-03 (B8).** Removed 2026-12-01 by mistake, restored. A stub since 2026-08-26, wired to the per-row and bulk "Settle" in `src/pages/transaction/settlement/components/unsettled-table.tsx` | **Frontend:** keep both buttons; replace the "test action" warning with the answer's message | POST `settlement/settle`. Body `SettleUnsettledBody = { ids: string[] }`, the purchases' `id`, 1 to 500. Queues a `SettlementRun` due now for each merchant and payment method with a selected purchase due under its policy, which `apps/settlement` settles within about 2 minutes. It stamps nothing itself, and a purchase its policy doesn't release yet stays unsettled. Answers each id with `DUE`, `NOT_DUE_YET` (with `releaseAt`), `ALREADY_SETTLED`, `NOT_SETTLEABLE` (with the reason) or `NOT_FOUND`, plus the runs. See the 2026-12-03 (fifth change) block |

### 2.5 Not migrated

- **Reconciliation** (`GET reconciliation`, `GET reconciliation/calculate`, `POST reconciliation/file-upload/csv`) — **out of dashboard scope**. The business requirement is still under discussion, and the intent is a separate dedicated app (NestJS or Go, chosen for concurrency and a small memory footprint) that will also own scheduled / background file generation. Revisited only after everything else lands. See D5.

  > **Correction:** the frontend's actual calls (`reconciliation.api.ts`) are `GET reconciliation/recon`, `GET reconciliation/unrecon`, `GET reconciliation/calculate`, and `POST reconciliation/file-upload/csv` — four calls, not three, and the first one is `reconciliation/recon`, not bare `reconciliation`. `reconciliation/unrecon` was missing from this list entirely. Doesn't change the D5 scope decision — still deferred to the dedicated reconciliation app — but the path here was wrong and incomplete. Separately: the standalone `apps/settlerecon` microservice referenced elsewhere in this doc (§2.4's intro) no longer exists in this repo on `dev` (removed per the "Remove SettleRecon Apps" commit) — doesn't affect the dashboard's own `settlement` module, which is self-contained, but the settlerecon `schema.prisma` this doc cites for verification is no longer available to re-check.

- **Region lookup** (`getProvinces`/`getRegencies`/`getDistricts`/`getVillages`) — the frontend calls `emsifa.com/api-wilayah-indonesia` **directly** from the browser, no backend involvement. Nothing to port.
- **CSV export endpoints** — legacy has `GET transactions/{purchase,topup,withdraw,disbursement}/csv`. The frontend doesn't call them yet. Not migrating now; noted here because they're an obvious near-future ask.
- **`:id/detail` endpoints** — legacy has per-transaction detail routes the frontend doesn't call. Same treatment.

### 2.6 Revised totals (2026-08-25 verification pass, `dev` branch; row 53 added 2026-08-28, frontend caller added same day)

The frontend calls **53 endpoints**, not 41: 49 in the dashboard's scope (38 originally tracked + 10 found by the 2026-08-25 pass, rows 39–48, + row 53 once the frontend added its caller) plus the 4 out-of-scope reconciliation calls (§2.5, corrected from 3).

**Row 53 no longer inverts the direction of this inventory.** It used to be the one row that started from the backend rather than a frontend call, with no caller to check against; now that the frontend caller exists (`updateAllowedIps`, commit `9d749a8`), it folds into the same "ported and working" bucket as every other ✅ row below.

| | Count |
|---|---|
| In scope, ported and working as the frontend calls it (rows 15, 16, 39 landed/moved here 2026-08-26; row 53 added 2026-08-28; row 6's only issue was ever a frontend role-scope gap, never a backend defect) | 36 |
| In scope, ported but with a real path-level defect | 0 *(was 2 — rows 15, 16 — as of 2026-08-25; fixed on the frontend 2026-08-26, see §2.1 note)* |
| In scope, not yet ported — fee-calculation dependency; D17's balance-ledger half fixed 2026-10-12 (rows 31, 32, 33, 35) | 4 |
| In scope, stubbed 2026-08-26 — route/DTO real, handler is a deliberate no-op (rows 40–48) | 9 |
| **Total in scope** | **49** |
| Backend-first, awaiting a frontend caller | 0 *(was 1 — row 53, IP allowlist — from 2026-08-28 until the frontend added `updateAllowedIps` the same day)* |
| Out of scope — reconciliation (deferred per D5) | 4 |
| Out of scope — region lookup (frontend calls a third party directly) | 4 |

The role-name drift, the config base-URL disagreement, the merchant-signature path mismatch (rows 15/16/39), and the D1 frontend bug on row 33 were all flagged as live problems on 2026-08-25 and confirmed fixed on the frontend as of 2026-08-26. Separately, on 2026-08-26 rows 39–48 (the 10 previously-🆕 endpoints) got real controllers/DTOs added to `apps/dashboard` — row 39 for real, rows 40–48 as stubs pending real logic (see the callouts at the top of §2 and on the affected rows). What's left un-implemented is now purely rows 31/32/33/35, gated on the D17 decision — everything else the frontend calls has *a* route to hit, even where the business logic behind it still needs writing.

Section 7's progress checklist below still says "35 of 38 ported" — that line predates this pass and reflects the original 38-endpoint count, not the 48 found here. Left as-is since only §2 was in scope for this audit; whoever picks up rows 39–48 should update §7 alongside them.

**For the frontend team, 2026-08-28:** the only change requiring work on your side is **row 53** plus the new `allowedIps` field on row 39's response. Nothing existing broke — `status` gained a field, which is additive. See the row 53 callout in §2.1 for the request/response shapes and the three UI points that matter.

**For the frontend team, updated 2026-10-27 — read D19 first.** Row **24** no longer accepts `?providerName=` (D18). Rows **29, 30, 34, 36, 37, 38** now return the applicable canonical Prisma reference fields listed in D19; the old `externalId`/`referenceId` aliases are gone. The 2026-10-26 cleanup also removed `reconciliationAt` from the dashboard transaction DTOs; remove matching blank columns/CSV fields on the frontend. D18 covers row 24.

**Update (2026-08-28, later same day): row 53 done.** Commit `9d749a8` adds the IP whitelist card and its caller — see the "Update" note appended to the row 53 callout in §2.1 for what was verified and the one gap it turned up (generic validation-error messages hid which entry was malformed, dashboard-wide, not just here — fixed the same day, commit `b7578bf`, see the same callout). Nothing in this doc's scope remains without at least a route to hit; what's left open is D17/D3 (§5) and the 🟡-stubbed handlers (rows 40–48), none of which are new to this pass.

**Update (2026-09-13): re-audited backend, frontend, and this doc against each other end to end.** Every route in `apps/dashboard` was re-listed from the controllers directly (`grep` across every `*.controller.ts`) and matches this inventory exactly — no backend route exists that isn't already a row here, and nothing already-ported regressed. One new gap found, **D21** (§5): the frontend's `39fd47b` ("feat: change withdraw flow, add bank transfer and usdt withdraw. new withdraw approval for admin") added a `withdrawMethod`/`bankName`/`accountNumber` split to the withdraw-create request and response (rows 34, 35) and an `approvalMethod` to the approve request (row 40), none of which the schema or the stub DTO has caught up to yet. Not urgent — rows 35/40 are still gated on D17 regardless — but tracked now rather than found again the next time someone reads this doc against the code. No other new frontend-called endpoint exists beyond the 53 already tracked; confirmed by re-listing `src/api/*.api.ts` and diffing against the previous pass's list.

**Update (2026-11-30): the write path is built.** Rows 31, 32, 33 and 35 are ported, and rows 40 and 41 are real handlers, not stubs. In the table above, "not yet ported" is now 0, and "stubbed" is 7 (rows 42–48). Row 40 refuses `API` approval until B31. See the 2026-11-30 (second change) block.

*2026-12-01: "stubbed" is now 0 (B8, B9). Rows 44 and 47 are built, rows 43 and 46 answer 422 until B10, and rows 42, 45 and 48 are removed.* *2026-12-03: rows 42, 45 and 48 are restored and built (the fifth change), so of rows 40–48 only 43 and 46 are still unbuilt.*

**Update (2026-12-06): this inventory's 53 endpoints are no longer the whole surface, and that is fine.** The frontend now makes 75 calls to us against 71 routes, counting everything added backend-first since §2.6 was written — the super-admin routes (§2.7), the merchant settlement policy (§2.8), the self-service pair (§2.9), and B10's, B12's and B18's reads and writes. The live call-by-call matrix is `new-task-backend.md`'s Appendix A, regenerated from both codebases on 2026-12-06; §2 is kept as the migration's own history. Every route we serve has a caller as of that date.

### 2.7 Backend-first: super-admin routes (added 2026-11-05 → 2026-11-09)

New `SuperAdminController` (`apps/dashboard/src/super-admin`). It has no legacy equivalent. **It has frontend callers since `e8fc4da` (2026-11-20)**: the SUPER_ADMIN-only "Super Admin" menu has one screen per route group, and the caller column below names each function. The rows are still not folded into §2.6's 49 in-scope totals, which predate them. All nine are `@Roles(ROLE.SUPER_ADMIN)` at class level, and that **is enforced** (`RolesGuard` is registered). Every array endpoint uses `ParseDtoArrayPipe` plus service-level batch checks. In practice:

- `[]` is a 400.
- Duplicate keys are a 400.
- A rejected batch writes nothing.
- A 422 key depends on which layer rejected the entry:
  - **Business-rule failures** (unknown provider, unsupported transaction type, window overlap, retire refused) are keyed `[i].field`.
  - **DTO-shape failures** (wrong JSON type, bad pattern) are keyed by the **bare field name** of the first failing entry, with no row index. *Corrected 2026-11-10:* Nest's `ParseArrayPipe` validates entries with `Promise.all` and the inner `ValidationPipe` throws on the first entry that fails.

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 54 | POST | `super-admin/register-admin` | *(none — new)* | `registerAdmin` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`e0870db`, 2026-11-05) | None. The Super Admin > Register Admin screen (`e8fc4da`) enforces the 16-character minimum and shows the `@EmailUnique()` refusal | `CreateAdminDto { email, password (min 16), fullname, address, phone }` |
| 55 | POST | `super-admin/reset-password` | *(none — new)* | `resetSuperAdminPassword` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`e0870db`) | None. Resetting `superadmin@pg.id`/`agentinternal@pg.id` is the documented first step after go-live (`named-principals.md` §6); each login on the provisioning password logs a warning until it's done. The Super Admin > Reset Password screen (`e8fc4da`) now does it, enforces the 16-character minimum, and shows the 404 and the machine-principal 403 as returned. It is also, for now, the only way to give a dashboard-created account its own password (D29) | `ResetPasswordDto { email, password (min 16) }` |
| 56 | POST | `super-admin/base-fee` | *(none — new)* | `upsertSuperAdminBaseFees` — **matches; add and edit (2026-11-23)** | `SUPER_ADMIN` (enforced) | ✅ Fixed (`18ee3dc`, 2026-11-06) | **Done (D35 #2, `4b60f52`).** The Super Admin > Base Fees screen sends `isActive` as a JSON boolean (settling D25) and money/percentage as decimal strings. It can also add a triple: the provider comes from row 60's active rows, and the method from `common/div?div=PAYMENT_METHOD_<type>`, which applies the same `transactionTypes` rule as this POST. It warns when the triple already exists or is soft-deleted, and confirms before a save restores a deleted row. A retired provider's rows are refused here (`provider 'X' is not configured`); the screen doesn't lock them yet (frontend, optional). See D25 for the full rejection table | Array of `UpsertBaseFeeDto { providerName, paymentMethodName, transactionType, isActive: boolean, feeProviderFixed: "1000.00", feeProviderPercentage: "0.7250" }`. `isActive` must be a real JSON boolean |
| 57 | GET | `super-admin/base-fee` | *(none — new)* | `getSuperAdminBaseFees` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`18ee3dc`; `isActive`/`deletedAt` added `1f8fda1`) | Use only on an admin fee-config screen; `fee/config` (row 19) stays the operational read | — returns `BaseFeeDto[]` **including inactive and soft-deleted** rows |
| 58 | POST | `super-admin/provider` | *(none — new)* | `upsertSuperAdminProviders` — **matches (2026-11-23)** | `SUPER_ADMIN` (enforced) | ✅ Live (`5e44ef6`, 2026-11-09) | **Done (D35 #1, `1b0b039`).** Activates or reactivates a partner (D27). Required before any base fee or settlement window can be created for that partner in production. The Super Admin > Providers screen re-activates a retired row and, through Activate New Provider, activates a partner that was never configured. It offers `ProviderNameEnum` minus `INTERNAL`, less the names row 60 already returns. **2026-11-29:** its hand-kept copy of the enum is missing `SBI` and `NOBU` (`7bd58d8`, `79ed2bf`), so neither can be activated from the screen yet (D35) | Array of `{ name: ProviderNameEnum }` |
| 59 | POST | `super-admin/provider/retire` | *(none — new)* | `retireSuperAdminProviders` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`b711389`, 2026-11-09) | Refused (422 naming the fee codes) while the provider still has an active base fee; `INTERNAL` is always refused (D27). The screen disables Retire for `INTERNAL` and shows the fee-code refusal. Retiring leaves the partner's settlement windows in force (see the 2026-11-20 block). It also blocks every later window write for that provider (row 61), so its windows have to be closed **before** retiring. Since `72b523f` the screen's confirm says so and names how many windows are in force. **Since 2026-12-03 (B25) the backend refuses it too:** a 422 naming each window in force or upcoming | Array of `{ name: ProviderNameEnum }` |
| 60 | GET | `super-admin/provider` | *(none — new)* | `getSuperAdminProviders` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`5e44ef6`) | `common/div?div=PROVIDER` (row 18) stays the dropdown read | — returns `ProviderDto { name, createdAt, deletedAt }[]`, retired included |
| 61 | POST | `super-admin/settlement-window` | *(none — new)* | `upsertSettlementWindows` — **matches; one follow-up (D35)** | `SUPER_ADMIN` (enforced) | ✅ Fixed 2026-11-09 (`b4e10c4`; it was a 500 on every request from `3a776b2`) | **Frontend (D35), one follow-up.** The Super Admin > Settlement Windows screen (`e8fc4da`) has Add, Correct, Replace and Close. Replace sends the closing entry and the new row in one batch. Correct resends `effectiveFrom`, `effectiveTo`, `settlementTime` and, since `4b60f52`, `timezone`. Also since `4b60f52`: the label's value is upper-cased, and Close says when it removes a purchase method's last in-force window. Since `f91ce2c`, the modal warning and the table banner compare effective periods, as your overlap check does, so a future-dated overlap warns too. The banner still counts an overlap that has already ended (D35). **Retired providers (2026-11-23):** `assertSettlementWindowsAreUsable()` refuses a retired provider, so its windows can't be closed after a retire (row 59). Since `72b523f` the screen locks those rows. **Background, more valuable since `5c7ffad` (2026-11-11):** Production now starts with **no** windows for any partner, so `FOLLOW_UPSTREAM` resolves nothing until rows are posted here. This is the API the frontend's parked `UpstreamSettlementWindow` screen was waiting for. The POST is an upsert on `(providerName, paymentMethodName, label, effectiveFrom)`: the same key corrects a row, and a new `effectiveFrom` is a new schedule. Don't offer `businessDaysOnly: true` (422). Show overlap errors against `label` (D26). The full rejection list is in the 2026-11-11 update block. **Settleability (2026-11-16, from `e383917`):** the API accepts several windows on one payment method, but settlement resolves by method alone, so a method with more than one in-force window — across providers too — is skipped and cannot settle under `FOLLOW_UPSTREAM` today. A screen should warn before saving a second in-force window for a method. **Correcting and replacing (2026-11-17, from `upsertSettlementWindow`):** unlike D32, an omitted optional field is **reset**, not kept — the update writes `effectiveTo ?? null`, `settlementTime ?? null` and `timezone ?? SETTLEMENT_TIMEZONE` — so an edit must resend the row's own `effectiveTo`/`settlementTime`, or it re-opens a closed window. A new `effectiveFrom` does not close the old row either: the overlap check needs **both** the hours and the effective periods to overlap, so a new schedule whose hours overlap the still-open old row is a 422 on `[i].label` ("already stored") unless the same batch also closes the old row. **Purchase methods only (2026-11-19, 10b):** settlement claims `PurchaseTransaction` alone, so a window on a non-purchase method (`TRANSFERBANK`, `TRANSFEREWALLET_*`) never settles anything. Under a `'*'` `FOLLOW_UPSTREAM` policy, a payout rail with two windows also logs an enqueuer error every tick. A screen should mark such windows as unused; `common/div?div=PAYMENT_METHOD_PURCHASE` lists the three purchase methods | Array of `UpsertSettlementWindowDto { providerName, paymentMethodName, label: /^[A-Z][A-Z0-9_]{1,23}$/, windowStart: "HH:MM", windowStartDayOffset: -1\|0, windowEnd: "HH:MM", settlementOffset: 0-31, settlementTime?: "HH:MM"\|null, businessDaysOnly: false, timezone?, effectiveFrom: ISO, effectiveTo?: ISO\|null }` |
| 62 | GET | `super-admin/settlement-window` | *(none — new)* | `getSettlementWindows` — **matches (2026-11-20)** | `SUPER_ADMIN` (enforced) | ✅ Live (`3a776b2`) | Returns derived `window`/`releases` display strings, so no client-side formatting is needed. A dev database has the four seeded windows; a production one starts empty (`5c7ffad`) | — returns `SettlementWindowDto[]` (`id`, provider/method/label, the time fields, `timezone`, `businessDaysOnly`, `effectiveFrom`/`effectiveTo` as `+07:00` ISO, `deletedAt`, `window`, `releases`), retired included, newest schedule first per rail |

---

### 2.8 Backend-first: merchant settlement policy (added 2026-11-13)

Not super-admin routes, unlike §2.7. These sit in `ConfigMerchantController`
beside the fee and shareholder writes, because a merchant's settlement terms are
per-merchant commercial configuration and an ADMIN owns them. They are the only
two routes in that controller with an enforced role — see the note under the
table.

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 63 | POST | `merchant/:merchantId/settlement-policy` | *(none — new)* | `upsertSettlementPolicies` — **matches, fixed 2026-11-16 (D33)** | `SUPER_ADMIN`, `ADMIN` (**enforced**) | ✅ Live (2026-11-13) | None blocking. The frontend sends an array upsert on `(paymentMethodName, effectiveFrom)`: a **new `effectiveFrom` supersedes** the terms before it, closing them in the same transaction, and the **same `effectiveFrom` corrects** that row in place, resent exactly as the GET returned it. `businessDaysOnly` is always sent `false`. `effectiveTo` is omitted to leave a stored end date alone. **Frontend, small (2026-11-19, D34) — done in `d35773d`:** a `'*'` row in `INSTANT`/`FIXED_DELAY`/`SCHEDULED` settles every method, so the tab and the modal now warn when such a row coexists with method rows. The dropdown offers only purchase methods, and the `INSTANT` hint is reworded. Checked against `runsFor` on 2026-11-20 | Array of `UpsertMerchantSettlementPolicyDto { paymentMethodName: "*" \| method, mode: INSTANT\|FOLLOW_UPSTREAM\|FIXED_DELAY\|SCHEDULED, delayDays?: 0-31, releaseTimes?: ["HH:MM"], businessDaysOnly: false, effectiveFrom: ISO, effectiveTo?: ISO\|null }`. **No `merchantId` in the body** — it is the path parameter |
| 64 | GET | `merchant/:merchantId/settlement-policy` | *(none — new)* | `getMerchantSettlementPolicies` — **matches, fixed 2026-11-16 (D33)**: reads `releases`/`deletedAt` and splits Current/Upcoming/History | `SUPER_ADMIN`, `ADMIN` (**enforced**) | ✅ Live (2026-11-13) | None blocking. Carries a derived `releases` string (`"T+2 at 10:00"`, `"daily at 06:00, 12:00"`, `"when the upstream settles"`, and for `INSTANT` `"within about 10 minutes of capture"` since 2026-12-03, `"immediately on capture"` before), so a listing row needs no mode-switching logic. 404 on an unknown merchant rather than an empty list | — returns `MerchantSettlementPolicyDto[]`: `id`, `merchantId`, `paymentMethodName`, `mode`, `releases`, `delayDays`, `releaseTimes`, `businessDaysOnly`, `effectiveFrom`/`effectiveTo`/`deletedAt` as `+07:00` ISO. Superseded and retired rows included, newest terms first per method |

> **These two carry `@Roles(SUPER_ADMIN, ADMIN)` and the rest of the controller
> does not.** Rows 20, 21, and the fee and shareholder POSTs have
> `@CheckPolicies()` alone, which enforces nothing (D3), so they are reachable
> by any authenticated role today — including a MERCHANT. That is tracked under
> D3 and was not a reason to ship a new route open: a merchant who could put
> itself on `INSTANT` would be writing itself a credit line against money we
> have not received. AGENT is excluded too, since an agent should not set the
> fees it earns a share of.

---

### 2.9 Frontend-first: self-service profile and password change (added 2026-11-24)

Like row 53, these are endpoints the frontend calls that don't exist in
`apps/dashboard` yet — but the opposite direction from row 53's "backend built
it, the UI has to catch up." Here the frontend decided the contract and is
calling it already, against its own mock (`fake/profile.fake.ts`), so My
Profile's edit-profile and change-password UI are both live in dev today.
Needed from you: the two real routes, matching the shapes below. Full write-up
in **D36**.

> *2026-12-01: both are built (B11). ADMIN needs 16 characters as well as SUPER_ADMIN. See the 2026-12-01 block.*

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 65 | POST | `user/change-password` | `users` | `changeMyPassword` (new, `src/api/user.api.ts`) | Any authenticated (own account) | ✅ **Built 2026-12-01 (B11).** 16 characters for SUPER_ADMIN and ADMIN, 8 otherwise; a wrong current password is a 422 | **Backend.** `named-principals.md` §7's "change my own password, requiring the current one." The mock does not check `currentPassword` against anything real (same convention as login — "password is ignored, any value works"); the real route must | `ChangePasswordDto { currentPassword: string, newPassword: string (min 8) }`. Verify `currentPassword` against the caller's own hash first — 401 if it doesn't match, the one case where leaving it unchecked (as the mock does) would be wrong — then set `newPassword` (hashed) on that same row. Nothing else changes. **Corrected 2026-11-29:** answer a mismatch with a 422 on `currentPassword` (`ApiError.validationFailed`), not a 401. The frontend's ky hook sends every 401 to the login page. Use a minimum of 16, at least for SUPER_ADMIN (`ResetPasswordDto`, `named-principals.md` §5.2) |
| 66 | PATCH | `user/profile` | `users` | `updateMyProfile` (new, `src/api/user.api.ts`) | Any authenticated (own account) | ✅ **Built 2026-12-01 (B11).** Email written only when it changed; returns the saved `ProfileDto` | **Backend.** My Profile's edit form (name + email), unhidden now that both this and row 65 exist on the frontend | `UpdateProfileDto { name: string, email: string }`. `email` → `User.email` (reuse `@EmailUnique()`, excluding the caller's own row; **2026-11-29:** the validator has no exclusion today, and the form always sends `email`, so a check that ignores the caller's row is needed). `name` is one wire field mapped to whichever column is that role's display name: `AdminDetail.fullname` / `AgentDetail.fullname` for ADMIN/SUPER_ADMIN/AGENT, `MerchantDetail.businessName` for MERCHANT — the same per-role split row 4's read side already documents. Returns the same `ProfileDto` shape as row 4 |

---

## 3. Module plan

Ported in dependency order. Each is self-contained: `controller` → `service` → `dto/`.

```
apps/dashboard/src/
├── shared/                  # ResponseDto, pagination, exceptions, filters, DTO decorators, DateHelper
├── auth/                    # JWT + local strategies, guards, decorators, POST /login   (endpoint 1)
└── modules/
    ├── permission/          # 2-3
    ├── user/                # 4-6    profile, register-merchant, register-agent
    ├── agent-detail/        # 7-10
    ├── merchant-detail/     # 11-14
    ├── merchant-signature/  # 15-16, 39
    ├── config-agent/        # 17
    ├── config-common/       # 18
    ├── config-fee/          # 19
    ├── config-merchant/     # 20-23
    ├── balance/             # 24-28
    ├── transaction-shared/  #        filter DTO, fee-detail DTO, date-range + fee-total helpers
    ├── purchase/            # 29, 42-44 (42-44 stubbed 2026-08-26)
    ├── topup/               # 30-33  (31/32/33 not yet implemented)
    ├── withdraw/            # 34-35, 40-41  (35 not yet implemented; 40-41 stubbed 2026-08-26)
    ├── disbursement/        # 36, 45-47 (45-47 stubbed 2026-08-26)
    └── settlement/          # 37-38, 48 (48 stubbed 2026-08-26)
```

`login` lives in `auth/` rather than `modules/` because that folder also holds the strategies and guards every other module depends on.

Write-path modules (`user`, `agent-detail`, `merchant-detail`, `merchant-signature`, `config-merchant`, `topup`, `withdraw`) use `PrismaMaster`. Everything else is `PrismaSlave`.

---

## 4. DTO conventions

### 4.1 Money — plain string, fixed 2 decimals

Legacy typed money fields as `Decimal` (decimal.js) and relied on `@ToDecimalFixed()` + a globally-registered `ClassSerializerInterceptor` to emit `"10000.00"`. The new convention keeps the wire format identical but makes the DTO type honest:

```ts
// Response DTO — field is the wire type
@ApiMoneyProperty()
@ToMoneyString()
nominal: string;          // "10000.00"

// Request DTO
@ApiMoneyProperty()
@IsMoney()
nominal: string;          // accepts "10000" or "10000.5" or "10000.50"
```

- `@ToMoneyString()` — `toPlainOnly` transform. Accepts Prisma `Decimal`, `string`, or `number`; emits `toFixed(2)`. Runs through `ClassSerializerInterceptor` (registered globally, same as legacy).
- `@IsMoney()` — class-validator constraint matching the existing TypeBox `MoneyType` pattern `^\d+(\.\d{1,2})?$`, so request validation is identical across the Fastify apps and dashboard.
- Internally, services still compute with `Decimal` — only the DTO boundary is string. No float arithmetic anywhere.

**On `@ApiProperty({ type: Decimal })`**: you asked to keep this for Swagger. One caveat worth knowing before I commit to it — `@nestjs/swagger` will introspect `Decimal` as a *model class*, and since decimal.js's `Decimal` has no `@ApiProperty`-decorated members, the generated schema comes out as an empty object (`{}` / `type: object`), not as a string. That's actively misleading in the rendered docs: the frontend dev reading Swagger sees an object where the wire carries `"10000.00"`.

So I've centralized it behind one decorator, `@ApiMoneyProperty()`, which emits an accurate schema:

```ts
{ type: 'string', format: 'decimal', pattern: '^\\d+(\\.\\d{1,2})?$', example: '10000.00' }
```

It's still a single decorator at each call site, so it's no more verbose than `@ApiProperty({ type: Decimal })` — and it's self-documenting, so you don't have to explain it verbally to the frontend dev. If you'd rather have the literal `type: Decimal`, it's a **one-line change inside `ApiMoneyProperty`** and every DTO picks it up. Your call — flagging, not overriding.

**Precision — settled (D4).** The rule across every schema:

| Kind | Prisma column | DTO decorators | Range |
|---|---|---|---|
| **Money** | `Decimal(15, 2) // Money` | `@IsMoney()` / `@ToMoneyString()` | up to 9,999,999,999,999.99 (~10 trillion IDR) |
| **Percentage** | `Decimal(8, 4) // Percentage` | `@IsPercentage()` / `@ToPercentageString()` | capped at 100 by the validator |

Every Decimal column carries a `// Money` or `// Percentage` marker, so the intended scale is greppable rather than inferred. Both decorators default to the right scale — `@IsPercentage()` is 4 decimals unless told otherwise. `@IsMoney()` also caps the integer part at 13 digits to match the column, so an over-wide amount returns a 422 naming the field rather than a Postgres numeric overflow the caller can't act on.

The widths were raised from an earlier `Decimal(10, 2)` / `Decimal(10, 4)`, which capped a single amount at 99,999,999.99 (~100 juta IDR) — a ceiling the accumulating balance-log columns would have reached first.

### 4.2 Dates — ISO 8601 string with Jakarta offset

**Recommendation: type date fields as plain `string`, carrying ISO 8601 with an explicit `+07:00` offset** — `2026-08-10T17:32:41+07:00`, exactly the format in the DANA doc you linked.

Reasoning:

1. **Same principle as money** — the DTO field type should be the wire type. One mental model for both, no "what does this serialize to?" guessing.
2. **The legacy type was already a fiction.** Legacy typed these as Luxon `DateTime`, but the frontend types the same fields as `string | null` (see `transaction-purchase.type.ts`). The contract was always a string; only the backend pretended otherwise.
3. **It matches the payment-gateway convention** you're targeting — DANA, Midtrans, and friends all specify ISO 8601 with an explicit offset. Being byte-identical to what your integrators emit makes cross-referencing logs and payloads trivial.
4. **It's SNAP-compatible.** SNAP mandates `yyyy-MM-ddTHH:mm:ss.SSSTZD` for `X-TIMESTAMP` (see [snap-standardization.md](snap-standardization.md) §5.3) — the same shape, plus milliseconds. Dashboard is internal/admin so it isn't SNAP-facing, but keeping the same family of format means no re-learning later.
5. **It removes a real failure mode.** A Luxon `DateTime` serializes through its own `toJSON()` in whatever zone it happens to hold. If one ever arrives in UTC, you silently emit `+00:00` and every downstream reader is 7 hours off, with no type error. A string built through one helper can't drift.

Implementation:

```ts
// Response DTO
@ApiDateProperty()
@ToJakartaISO()
createdAt: string;              // "2026-08-10T17:32:41+07:00"

@ApiDateProperty({ nullable: true })
@ToJakartaISONullable()
paidAt: string | null;

// Request DTO (query filters)
@ApiDateProperty({ required: false })
@ToJsDateNullable()
from: Date | null;              // parsed to JS Date for Prisma
```

- `@ToJakartaISO()` — `toPlainOnly`; takes a JS `Date` from Prisma and emits ISO with `+07:00` via the app-local `DateHelper` (`shared/helper/date.helper.ts`). It formats explicitly rather than calling Luxon's `toISO()`, which appends milliseconds — and `suppressMilliseconds` only drops them when they happen to be zero, so the shape would vary row to row.
- `@ToJsDateNullable()` — request side; parses an incoming ISO string to a JS `Date` (what Prisma wants), throwing `ApiError.invalidDate()` on garbage. Validation lives inside the transform because class-transformer runs *before* class-validator in Nest's pipe, same as legacy.
- No milliseconds, matching DANA's example. Trivial to switch on later if a SNAP-facing surface ever needs `.SSS`.

Timezone comes from `DateHelper`, which reads `TIMEZONE` (default `Asia/Jakarta`) — already set in `apps/dashboard/.env.example`.

Listing filters use the same helper to widen a range to whole days in that timezone. Taking the raw UTC instant would make `from=2026-08-01` start at 07:00 Jakarta and silently drop that morning's transactions.

### 4.3 Response envelope

Unchanged from legacy — the frontend's `ResponseDto<T>` in `global.type.ts` already matches:

```ts
{ statusCode, status, message, data, pagination, meta, error }
```

`ResponseInterceptor` wraps bare returns; returning a `Page<T>` populates `pagination`. `ResponseStatus` keeps the legacy enum (`CREATED`/`UPDATED`/`SUCCESS`/`ERROR`/`PARTIAL_SUCCESS`).

> **Fixed on the frontend, commit `3f52bf4`** ("refactor: consolidate permission response types with real backend shape") — predates this doc's first audit pass, only just cross-referenced here. This note originally flagged the frontend's local `ResponseStatus` enum as missing `UPDATED`, which the backend emits on every PATCH. `src/api/global.type.ts` now declares `CREATED`/`UPDATED`/`SUCCESS`/`ERROR`/`PARTIAL_SUCCESS` — the full set, matching this backend exactly. Confirmed by reading the current file; no other envelope field drifted.

---

## 5. Decisions

Thirty-seven entries (D1–D37), each a real defect or ambiguity found while reading the legacy code — or, from D24 on, a change the backend has made that reaches your side, or, from D36, a new contract the frontend is asking you to build. Most are settled; the four in the table below are still open, D37 (login and sessions) added 2026-12-06. D3 (authorization) and D29 (registration) were settled on 2026-11-30, by the change described in that day's first update block, and D21 (withdrawal writes) by its second. D36 (the self-service routes) was settled on 2026-12-01, by B11, and D22 (manual balance adjustment) on 2026-12-02, by B12. D28, D30, D31, D33 and D35 are frontend defects found during the frontend-side comparisons, and none needs a backend change. D34 had a backend half and a frontend half. Their status:

- **D21** is settled (2026-11-30). The withdrawal contract is decided and create, approve and reject are built. `API` approval is refused until B31.
- **D28** was fixed on the frontend on 2026-11-10.
- **D29** is settled. The frontend half (`bankCode`, the password, and the ADMIN/SUPER_ADMIN registrar change) landed by 2026-11-24. The backend half landed 2026-11-30: `MERCHANT_REGISTRAR_ROLES` is `[SUPER_ADMIN, ADMIN]`, with AGENT removed, and `registerMerchant` no longer writes a registrar shareholder row.
- **D30** was fixed in `b77c1af`.
- **D31**, found 2026-11-11 in the handlers that D30's fix rewrote, was fixed the same day (`bd0c56f`). Its side question, whether shareholders can be cleared to none, is still open for the backend; see the end of D31.
- **D33**, found 2026-11-16, was fixed the same day. Its two side questions (merchant read access, removing a mistaken policy row) are still open for the backend/product; see the end of D33.
- **D34**, found 2026-11-19 from build-order finding 10b. The frontend half, three small fixes on the settlement-policy tab, was done the same day (`d35773d`) and checked on 2026-11-20. The backend half, the wildcard claim, is built and held for review (B14, 2026-12-03): on `dev` as `636a870`, not yet in `main`.
- **D35**, found 2026-11-20 in the Super Admin screens (`e8fc4da`), is settled (2026-12-03). Its three go-live gaps were fixed the same day (`1b0b039`, `4b60f52`), the two 2026-11-23 follow-ups in `72b523f` and `f91ce2c`, and the last two items, SBI/NOBU in the list and the ended-overlap banner, in `dbc21b7` and `5bba869`. The provider-list endpoint it suggested exists since 2026-12-03 (`GET super-admin/provider-names`, B24).
- **D25**'s one caller-side change landed with the same screens (`e8fc4da`), so it is settled.
- **D22** is settled (2026-12-02). Manual balance adjustment is built (B12): `POST` and `GET balance/adjustment`, admin-only, with a mandatory reason and the history. Its read side and the admin profit view were done earlier.
- **D36**, added 2026-11-24, is settled (2026-12-01). Both self-service routes are built (B11), with the three 2026-11-29 corrections: a 422 rather than a 401 for a wrong current password, an email check that ignores the caller, and a minimum of 16, which applies to ADMIN as well as SUPER_ADMIN.

### Open — needs a decision or action

| # | What | Who acts | Why it matters |
|---|---|---|---|
| **D34** | Settlement doesn't honour a method's own policy while the merchant's `'*'` policy is `INSTANT`/`FIXED_DELAY`/`SCHEDULED` (build-order 10b), and it settles purchase methods only | **You:** review the wildcard-claim fix before `dev` next reaches `main` (B14, `636a870` on `dev`, built 2026-12-03: a `'*'` run skips methods with their own policy), and decide whether the policy POST should refuse non-purchase methods (B27). **Frontend:** done (`d35773d`) — the tab warns, offers purchase methods only, and the `INSTANT` hint is fixed; remove the warning once B14 reaches `main` | A `'*'` `INSTANT` merchant with a `QRIS` delay is paid for QRIS within ten minutes: the early payout the design exists to prevent. Latent, because no merchant with that shape has purchases yet |
| **D10** | ~~`prisma migrate` unusable repo-wide~~ — **fixed**; one item remains | **You** | Decide how to baseline: the dev DB has tables (from `db push`) but no migration history |
| **D8** | `GET permissions` serves two opposite needs from one URL. `GET permissions/me` is built (B17, 2026-12-03) and the frontend switched to it (2026-12-04) | **You, and nothing blocks it:** make `GET permissions` and `/:id` admin-only. Confirmed 2026-12-06 that nothing calls either. Also B32's part 6 | Every signed-in user gets the full admin menu client-side. UI-only, not a data breach |
| **D37** | Login and sessions: no per-account throttle, tokens can't be revoked, unknown emails answer faster, credentials accepted in the query string, Swagger public in production (found 2026-12-06) | **You:** B32, all of it. **Frontend:** security headers ✅ done 2026-12-06 (`47f989f`); it owes only a `POST logout` call once your part 2 lands | `POST login` can be guessed at 20 requests a second per IP; a stolen or orphaned token works for 12 hours |

> **D17, D18, D19, D23, D24, and D15 are settled.** D22 is settled too (2026-12-02): its read side and admin profit view were done earlier, and manual adjustment is built (B12). D21 is settled (2026-11-30): withdrawal writes are built, with `API` approval left to B31. D32 and its frontend half D33 are both settled. D34's frontend half is done; its backend half is built and held for review (B14, 2026-12-03). D25 is settled (2026-11-20). D35 is settled (2026-12-03): every item is fixed on the frontend. D3 and D29 are settled (2026-11-30). D36 is settled (2026-12-01): both self-service routes are built (B11).

### Settled — no action needed

| # | What | Outcome |
|---|---|---|
| D1 | Frontend's "reject" button posted to `/approve` | **Fixed on both sides.** The frontend fixed the URL on 2026-08-26 (`2df39fa`), and the backend built `transactions/topup/approve` and `/reject` on 2026-11-30 (B5). Reject sets CANCELLED and moves no money; approve credits the merchant |
| D2 | `agent-detail/dropdown` was public | Fixed — auth required |
| D18 | Transaction v2 removed the internal balance provider and top-up metadata fields | **Resolved 2026-10-27** — frontend removed the provider filter and top-up metadata UI |
| D19 | Transaction v2 reference fields were missing from dashboard response DTOs | **Resolved by backend `050ee0b` and frontend `b3f7efc`** — transaction/settlement types, tables, and exports use the schema names |
| D23 | Merged schema and two DTOs (`WithdrawTransactionDto`, `DisbursementTransactionDto`) still used the pre-rename `recipientName`/`recipientAccount`/`recipientBankCode`/`recipientBankName` columns | **Fixed 2026-10-21** — both DTOs now declare `accountHolderName`/`accountNumber`/`bankCode`, matching the schema. `recipientBankName` dropped outright rather than derived (the frontend never read it, and deriving it needs a new `config.Bank` lookup that doesn't exist yet — a separate feature, not this fix). See the D23 write-up |
| D15 | Aggregate balances excluded PURCHASE while per-holder balances included it | **Resolved 2026-10-26** — aggregate and per-holder endpoints now sum `BalanceSnapshot` buckets, with no transaction-type filter |
| D24 | Settlement timing moved to `MerchantSettlementPolicy`; obsolete interval fields remained in legacy read DTOs | **Resolved 2026-10-26** — config GET DTOs no longer expose `settlementInterval` or `lastSettlementAt`; the frontend had already stopped sending the create field |
| D4 | Decimal precision | Settled: Money `Decimal(15,2)`, Percentage `Decimal(8,4)` |
| D5 | Reconciliation | Out of scope — future dedicated app |
| D6 | `libs/date-time` | Deleted; `DateHelper` moved into the dashboard |
| D7 | Login validation runs after the auth guard | Kept as legacy — outcome is correct, only the status code differs |
| D9 | Intended roles per endpoint | Recorded (enforcement pending D3) |
| D11 | Agent/merchant update threw on `email` | Fixed — split across `auth.User` and the detail table |
| D12 | Soft-deleted rows appeared in lists | Fixed — every query filters `deletedAt` |
| D13 | Array-body endpoints had a different error shape | Fixed — `ParseDtoArrayPipe` |
| D14 | `registerWebhook` was fire-and-forget | Fixed — awaited |
| D16 | Ordering had no tiebreak | Fixed — `createdAt DESC, id DESC` |
| D17 | Legacy balance-ledger write path: writes escaping their transaction, no advisory locks, wrong `merchantId` in the withdraw callback | **Fixed 2026-10-12** — not ported as originally recommended, but superseded by `@app/balance`'s `reserve()`/`post()`, which solves all three more robustly. Live in the purchase and disbursement paths, verified against fixtures and a nightly snapshot-integrity job. See the write-up for what this does and doesn't finish |
| D20 | `BaseFee.code` dropped from the config schema | Fixed — `BaseFeeDto.code` derived from the three columns, so the response is unchanged |
| D27 | No way to create a `Provider` outside development — the migrations insert `INTERNAL` alone and the only other writer refuses to run in production, so base fees, settlement windows and the provider dropdown were all dead for every real partner | **New surface, nothing required of you.** `POST` / `GET /super-admin/provider`. Activating a partner is now an audited call rather than a remembered SQL statement at cutover. *2026-11-23: the frontend's Providers screen activates a never-configured partner since `1b0b039` (D35 #1). A retired partner's windows can't be closed afterwards; see "Retiring one" and the 2026-11-23 block.* See the write-up |
| D30 | Agent-shareholder saves failed the backend's "submitted batch sums to exactly 100" rule | **Fixed on the frontend 2026-11-10** (`b77c1af`). The full set is sent (`N` → `U`), shares are kept at 4 decimals with the remainder on the last row, the total is checked as exactly 100 before submitting, and the mock enforces the same rule. A defect in the delete/add handlers that this fix rewrote was tracked as D31, fixed the next day |
| D31 | The rewritten agent-shareholder delete handler dropped earlier `D` rows, and the add handler turned `D` rows back into `U` | **Fixed on the frontend 2026-11-11** (`bd0c56f`). The delete handler now carries every existing `D` row through untouched, adding only the newly-deleted one. The add handler only removes the target id from the deleted set and resplits `live + the new row`, leaving other `D` rows alone. The last live shareholder's delete button is now disabled |
| D28 | Frontend fee-config payloads sent money/percentages as JSON numbers where the backend requires decimal strings | **Fixed on the frontend 2026-11-10** (`5e07d26`). All five DTOs are typed as strings, edits are serialized at 2/4 decimals at the API boundary, percentages display at 4 decimals, and the mock 422s a number. The separate total-rule problem in agent-shareholder saves was D30, fixed in `b77c1af` |
| D26 | Upstream settlement schedules had no write path — the two MotionPay windows were hardcoded in a seed, and Jatelindo and Teleanjar had none at all | **New surface, nothing required of you.** `POST` / `GET /super-admin/settlement-window` ship the admin write path. A screen for it is worth building when the fee-config screen gets a sibling; until then the rows go in by API call. *2026-11-23: the screen exists (Super Admin > Settlement Windows, `e8fc4da`), and D35's four fixes landed in `4b60f52`. Since `f91ce2c` its warnings compare effective periods (D35).* See the write-up |
| D32 | `MerchantSettlementPolicy` had no controller — the only writer was `registerMerchant`, so a merchant's settlement terms were fixed at registration and `INSTANT` / `FIXED_DELAY` / `SCHEDULED` were unreachable in production | **New surface, and your policy page can leave its mock.** `POST` / `GET /merchant/:merchantId/settlement-policy`, in the config-merchant module rather than super-admin. A new `effectiveFrom` supersedes the terms before it; the same one corrects that row. See the write-up |
| D33 | The frontend's settlement-policy tab predated D32's contract: one object instead of an array, no `businessDaysOnly` or `effectiveFrom`, no correct-in-place, and the tab was shown to `MERCHANT` | **Fixed on the frontend 2026-11-16** (`1a2bf47`). The POST now sends an array with both required fields, a "Correct" action resends the GET's exact `effectiveFrom` to edit a row in place, the listing splits Current/Upcoming/History and reads `releases`/`deletedAt`, the whole tab is hidden for any role but `adminSuper`, and the mock enforces the same contract. See the write-up |
| D25 | `POST /super-admin/base-fee` silently dropped `isActive` and accepted unusable triples; `BaseFee` gets no migration | **Fixed on the backend 2026-11-06/09; caller side settled 2026-11-20** (`e8fc4da`). The Super Admin > Base Fees screen sends `isActive` as a JSON boolean and shows the new 422s. Since `4b60f52` it can also add a base fee (D35 #2). See the write-up |
| D21 | The frontend's withdrawal create/approve flow (bank or USDT, API or manual approval) had no backend contract, and the routes were missing or stubs | **Settled 2026-11-30.** The create body is `{ nominal, paymentMethodName: TRANSFERBANK \| USDT, bankCode?, accountNumber?, accountHolderName? }`, in the listing's own names. Create reserves the amount plus fees; `MANUAL` approval completes it; reject releases it. `API` approval is refused until B31. The frontend switches to the new body. See the write-up and the 2026-11-30 (second change) block |
| D3 | Authorization was authentication only: most routes carried no enforced role, and no read was limited to the caller's own data | **Fixed 2026-11-30.** Every dashboard route carries a `@Roles()` list from `auth.constant.ts` (D9), guarded by `auth/roles-coverage.spec.ts`. `CallerScopeService` limits every read: a MERCHANT to itself, an AGENT to itself and its merchants, with a 403 for anyone else's id. `@CheckPolicies()` stays decoration. See the write-up and the 2026-11-30 block |
| D29 | Dashboard registration hardcoded a shared password, `createAgent` sent the bank name as `bankCode`, and only AGENT could register a merchant | **Fixed on both sides.** The frontend parts landed by 2026-11-24. On 2026-11-30 `MERCHANT_REGISTRAR_ROLES` became `[SUPER_ADMIN, ADMIN]`: an agent now gets a 403, and `registerMerchant` no longer writes a 0% registrar shareholder. See the write-up |
| D36 | Self-service change-password and edit-profile didn't exist on the backend, while the frontend already called both against its own mock | **Built 2026-12-01 (B11).** `PATCH user/profile` and `POST user/change-password`, on the caller's own account only. A wrong current password is a 422; the email check ignores the caller's own row; SUPER_ADMIN and ADMIN need 16 characters. The frontend's forms work unchanged, and it raised its own rule to 16 for both admin roles on 2026-12-04 (its old To do #3, now under Done › Accounts). See the write-up and the 2026-12-01 block |
| D35 | The Super Admin screens couldn't bring a partner live in production: no way to activate a never-configured provider, add a base fee, or enter windows safely | **Fixed on the frontend, in six items** (`1b0b039`, `4b60f52`, `72b523f`, `f91ce2c`, `dbc21b7`, `5bba869`), checked 2026-12-03. The backend added the provider-names endpoint and the retire guard it suggested (B24, B25) |

---

### D1 — Frontend `rejectTransactionTopUp` posted to `/approve` → **fixed on the frontend; backend implements both**

> **2026-11-30: the backend half is done.** `POST transactions/topup/approve` and `/reject` exist (B5). Approve credits the merchant; reject sets CANCELLED and moves no money. Both work from PENDING only, so the top-up page's reject on a SUCCESS row and approve on a FAILED row now answer 409; the frontend should show both buttons on PENDING rows only.

`transaction-top-up.api.ts` originally read:

```ts
export function rejectTransactionTopUp(body: StatusTopUp) {
  return kyTransaction.post("transactions/topup/approve", { ... });  // ← should be /reject
}
```

At the time this was written, clicking "reject" in the dashboard **approved the top-up** — real money movement in the wrong direction.

**Decision**: the dashboard implements `POST transactions/topup/approve` *and* `POST transactions/topup/reject` correctly, matching legacy. The frontend one-liner is a separate fix on the frontend dev's side.

**Fixed on the frontend, 2026-08-26 (commit `2df39fa`)** — `rejectTransactionTopUp()` now posts to `transactions/topup/reject`. Re-confirmed by re-reading the current source during this 2026-10-01 pass: still correct, nothing regressed. The backend half is unaffected by this — `apps/dashboard`'s `TopupController` still only implements `GET`, with `POST /approve` and `POST /reject` explicitly commented as not ported. D17, which used to block this, is fixed as of 2026-10-12 (see D22); what's left is implementation effort against a now-proven pattern, tracked under D22 rather than a separate blocker. So the frontend will call the right URL the moment either endpoint exists; it's simply calling it into a 404 today.

### D2 — `agent-detail/dropdown` was `@PublicApi()` → **removed**

Legacy left the agent dropdown unauthenticated, leaking the full agent list (userId, profileId, fullname) to anyone who could reach the host. `merchant-detail/dropdown` was not public, confirming it was an oversight rather than a design choice.

**Decision**: no `@PublicApi()` on this endpoint. `POST /login` is the only public route in the app.

### D3 — Authorization depth → **fixed 2026-11-30: every route has a role list, and every read is scoped to the caller**

> **Status, 2026-11-30.** Both halves of authorization are enforced.
>
> - **Who may call a route.** `RolesGuard` has been registered since 2026-11-09 (`app.module.ts`). Every dashboard route now carries a `@Roles()` list, either on the handler or on its controller. The lists are named for what they permit, in `apps/dashboard/src/auth/auth.constant.ts`; D9 maps them to routes. `auth/roles-coverage.spec.ts` fails if a route is added without one. The only exceptions are `AuthController`, `AppController` and `HealthController`.
> - **Which rows the caller gets.** The new `CallerScopeService` (`apps/dashboard/src/auth/scope/`) limits each read to the caller:
>   - a MERCHANT sees itself;
>   - an AGENT sees itself and the merchants it holds a live `AgentShareholder` row in;
>   - SUPER_ADMIN and ADMIN see everything.
>
>   Controllers call it before their services. A request for someone else's id is a 403, and a list with no filter returns only what the caller may see. Covered by `auth/scope/caller-scope.service.spec.ts`.
> - **Still decoration:** `@CheckPolicies()`. No `PoliciesGuard` exists, and nothing needs one; the role lists and the scope service carry the rules.
>
> The rest of this entry is the original decision, kept for the history.

Legacy wired CASL `@CheckPolicies` then commented it out on nearly every controller, so any authenticated user could read or update any agent or merchant.

**Decision** (2026-08, superseded above): only **authentication** was enforced at first. Both authorization decorators were attached to every route but read by nothing, pending an internal decision on the role model.

| Decorator | Status (original) | Status (2026-11-30) |
|---|---|---|
| `JwtAuthGuard` | **Enforced**, registered globally | Unchanged |
| `@Roles(...)` | Metadata only; `RolesGuard` not registered | **Enforced on every route**; registered since 2026-11-09 |
| `@CheckPolicies()` | Metadata only; no `PoliciesGuard` | Unchanged, still decoration |

This is the inverse of legacy's failure mode, which had real policies written out and then commented out — reading as "authorized" at a glance while enforcing nothing.

### D4 — Decimal precision → **Money `Decimal(15,2)`, Percentage `Decimal(8,4)`, everywhere**

Settled and applied across all schemas, with `// Money` / `// Percentage` markers on every Decimal column. See §4.1 for the DTO side and the range each width allows.

The dashboard's merged schema is generated from the source schemas rather than hand-maintained — see §6.1. That automation exists because of this decision: the precision rework landed in `apps/config` and `apps/transaction` while the dashboard's hand-copied schema silently kept the old types.

### D5 — Reconciliation → **out of scope**

Deferred entirely; a separate dedicated app will own it along with scheduled / background file generation. See §2.5.

### D6 — `libs/date-time` → **deleted, moved into the dashboard**

The lib's barrel was also broken (it exported two files that never existed), so nothing could have imported it anyway.

**Decision**: `DateHelper` now lives at `apps/dashboard/src/shared/helper/date.helper.ts` and the lib is gone. Rationale: the transactional backends will each need date handling shaped by whatever their upstream provider / PJP mandates, so a single shared Luxon helper would have been a false abstraction. The dashboard's copy serves only the internal frontend. Removed from `nest-cli.json`, the `tsconfig.json` paths, and the Jest `moduleNameMapper`; all five apps verified building afterwards.

### D7 — Login validation runs *after* the auth guard → **kept as legacy**

`POST /login` carries `@ApiBody({ type: LoginDto })`, but `LoginDto`'s class-validator rules never execute: Nest runs guards before pipes, and `LocalAuthGuard` reads `email`/`password` straight off the raw body. Verified live — posting `{"email":"not-an-email","password":""}` returns **401**, not the 422 the DTO implies.

**Decision**: keep legacy behaviour. The outcome (rejected login) is correct; only the status code differs. Noted so the Swagger contract isn't mistaken for enforced validation.

**Revisited 2026-12-06 (D37):** the status code is not the only effect. `passport-local` also reads `email` and `password` from the query string, which is logged with `req.url`, and a non-string `email` reaches Prisma and answers 500. D37 asks for body-only, string-only credentials; objects are already refused, so this was never an injection path.

### D8 — `GET permissions` serves two different needs → **half done: `GET permissions/me` is built (B17, 2026-12-03) and the frontend switched to it (2026-12-04); `GET permissions` and `/:id` turning admin-only is ours, and nothing blocks it**

> **2026-12-03 (B17):** `GET permissions/me` returns the rows assigned to the caller's role, the same shape as `GET permissions`. A row with no role goes to nobody.
> - **Frontend: ✅ done 2026-12-04** (`03a3c34`). `getPermissionByAuthInfo()` calls `/me`, and its mock answers it with the signed-in account's own role's rows. The change also fixed a timing bug of its own: the ability guard used to set the ability in an effect's cleanup, so it lagged one change behind and stayed empty after login.
> - **Backend, now unblocked:** make `GET permissions` and `/:id` admin-only. Re-checked at frontend `f31f0d4` on 2026-12-06: nothing calls either route. `fetchPermissionAll()` and `fetchPermissionById()` in `src/store/permission.ts` still have no caller, so the change breaks nothing. It is B32's part 6.

The frontend calls this one endpoint from two places with opposite intentions:

| Caller | File | Wants |
|---|---|---|
| `getPermissionByAuthInfo()` | `store/ability.store.ts` → `router/guard/ability.guard.tsx` | **the caller's own** permissions, to build a CASL ability and render the menu |
| `fetchPermissionAll()` | `store/permission.ts` | **all** permissions, presumably for a permission-management screen |

Legacy's `findAll()` returns every permission row regardless of caller. So the ability built in `buildAbilityFromPermissions()` is the *union of all roles' permissions* for every signed-in user — meaning an agent or merchant session gets the full admin menu client-side.

**Impact is UI-only**, not a data breach: server-side authorization is the role gate (D3), which is unaffected. But it's misleading navigation, and the naming shows the intent was per-user.

**Decision**: port legacy behaviour unchanged. Scoping it to the caller's role would silently break `fetchPermissionAll()`, since both hit the same URL — the real fix is two endpoints (`GET permissions` for management, `GET permissions/me` for the ability), which needs a coordinated frontend change. Raising it rather than choosing unilaterally.

Consequence for now: `GET permissions` is **deliberately not role-gated**. Gating it to admins would leave agent/merchant sessions with no navigation at all.

### D9 — Roles per endpoint → **enforced on every route, 2026-11-30 (see D3)**

Every list below is a constant in `apps/dashboard/src/auth/auth.constant.ts`, named for what it permits, so widening one never widens another. `RolesGuard` also lets SUPER_ADMIN through every `@Roles()`. "Scoped" means `CallerScopeService` narrows the rows to the caller: a MERCHANT sees itself, and an AGENT sees itself and the merchants it holds a live share in.

| Endpoint | Role list | Who | Scoped |
|---|---|---|---|
| `POST login` | `@PublicApi()` | anyone | — |
| `POST auth-info` | none (exempt) | any signed-in caller; echoes its own token | — |
| `GET user/profile` | `DASHBOARD_ROLES` | SUPER_ADMIN, ADMIN, AGENT, MERCHANT | own profile only |
| `POST user/admin/register-merchant` | `MERCHANT_REGISTRAR_ROLES` | SUPER_ADMIN, ADMIN (**no AGENT**, D29 part 3) | — |
| `POST user/admin/register-agent` | `AGENT_ADMIN_ROLES` | SUPER_ADMIN, ADMIN | — |
| `GET permissions`, `GET permissions/:id` | `DASHBOARD_ROLES` (class) | all four; see D8 | — |
| `GET permissions/me` (B17, 2026-12-03) | `DASHBOARD_ROLES` (class) | all four | the caller's own role's rows |
| `GET agent-detail`, `PATCH agent-detail/update/:userId` | `AGENT_ADMIN_ROLES` | SUPER_ADMIN, ADMIN | — |
| `GET agent-detail/dropdown` | `DASHBOARD_ROLES` | all four | MERCHANT: its shareholders; AGENT: itself and its co-shareholders |
| `GET agent-detail/:userId`, `GET agent/:agentId/merchants`, `GET balance/agent/:agentId` | `AGENT_READ_ROLES` | SUPER_ADMIN, ADMIN, AGENT | AGENT: itself only |
| `GET merchant-detail`, `GET merchant-detail/dropdown`, `PATCH merchant-detail/update/:userId` | `MERCHANT_ADMIN_ROLES` | SUPER_ADMIN, ADMIN | — |
| `GET merchant-detail/:userId`, `GET merchant/:merchantId/config`, `GET balance/merchant/:merchantId` | `DASHBOARD_ROLES` | all four | yes |
| ~~`GET merchant/:merchantId/interval` (leftover)~~ removed 2026-12-03 (B30) | — | — | — |
| `POST merchant/:merchantId/provider`, `/agent-shareholder`, `/settlement-policy`; `GET …/settlement-policy` | `MERCHANT_TERMS_ROLES` | SUPER_ADMIN, ADMIN | — |
| `merchant-signature/*` | `MERCHANT_INTEGRATION_ROLES` (class) | MERCHANT | acts on the caller's own merchant |
| `GET fee/config` | `BASE_FEE_READ_ROLES` | SUPER_ADMIN, ADMIN, MERCHANT | — (see note) |
| `GET common/div` | `DASHBOARD_ROLES` | all four | — |
| `GET balance/aggregate/internal`, `/merchant`, `/agent` | `BALANCE_AGGREGATE_ROLES` | SUPER_ADMIN, ADMIN | — |
| `POST balance/adjustment`, `GET balance/adjustment` (B12, 2026-12-02) | `BALANCE_ADJUSTMENT_ROLES` | SUPER_ADMIN, ADMIN | — |
| `GET transactions/purchase`, `/topup`, `/disbursement`, `/withdraw` | `DASHBOARD_ROLES` | all four | yes; withdrawals key on the holder's `userId`, so an AGENT also sees its own |
| `POST transactions/topup` | `TOPUP_REQUESTER_ROLES` | MERCHANT | the caller's own merchant; the service refuses an admin |
| `POST transactions/withdraw` | `WITHDRAW_REQUESTER_ROLES` | MERCHANT, AGENT | the caller's own balance; the service refuses an admin |
| `POST transactions/*/refresh-status`, `/notify-merchant`, `/resend-callback` (removed 2026-12-01, restored and built 2026-12-03, B9), `transactions/topup/approve`, `/reject`, `transactions/withdraw/approve`, `/reject` | `TRANSACTION_OPERATOR_ROLES` | SUPER_ADMIN, ADMIN | — |
| `POST transactions/disbursement/resolve`, `GET transactions/disbursement/stuck` (B10, 2026-12-02) | `TRANSACTION_OPERATOR_ROLES` | SUPER_ADMIN, ADMIN | — |
| `settlement/*`: `settled`, `unsettled`; `settle` (removed 2026-12-01, restored and built 2026-12-03, B8); `runs`, `runs/stuck`, `runs/:runId/batches` (B18, 2026-12-03) | `TRANSACTION_OPERATOR_ROLES` (class) | SUPER_ADMIN, ADMIN | — |
| `super-admin/*`, including `GET super-admin/provider-names` (B24, 2026-12-03) | `ROLE.SUPER_ADMIN` (class) | SUPER_ADMIN | — |
| `POST user/change-password`, `PATCH user/profile` (rows 65-66, B11, 2026-12-01) | `DASHBOARD_ROLES` | all four | own account only |

**`GET fee/config` still admits MERCHANT.** The frontend's merchant config page loads it for every role as a fallback list (`config-merchant-provider/index.tsx`), so refusing it would put a 403 on that page. It does let a merchant read every provider's base rates. Drop MERCHANT from `BASE_FEE_READ_ROLES` once the frontend loads it for admins only.

**Each list was checked against what the frontend calls for each role** (frontend `9d15eaf`). No screen the frontend shows a role calls a route that role is now refused. Two lists are wider than "admin only" for that reason:
- `agent-detail/dropdown`: the merchant detail and merchant config pages name a merchant's shareholders from it, for every role that can open them.
- `fee/config`: see the note above.

**Merchants used to be onboarded by their agent.** The internal team was issued an "AgentInternal" agent account and signed in as an agent to register merchants. `registerMerchant` then gave the registrar a 0% `AgentShareholder` row. **Decided 2026-11-24 and enforced 2026-11-30 (D29 part 3): only SUPER_ADMIN and ADMIN register merchants.** With no agent as registrar, `registerMerchant` no longer creates any shareholder row; an admin adds shareholders on the merchant's shareholder tab. Merchants an agent registered before keep their 0% rows.

### D10 — `prisma migrate` was unusable repo-wide → **fixed**

Found while setting up a local database to test against. Every `prisma migrate` path failed:

```
Error: The datasource.url property is required in your Prisma config file when using prisma migrate status.
```

Two compounding causes:

1. **No `prisma.config.ts` at the repo root.** Prisma 7 looks for the config in the working directory. Each app had one, but running from root found none — so `datasource.url` was undefined, which `migrate` requires (`generate` doesn't, which is why `prisma:generate:*` kept working and masked the problem).
2. **Passing `--config apps/auth/prisma.config.ts` didn't help**: that file declared `schema: 'apps/auth/prisma/schema.prisma'`, and Prisma resolves it relative to the *config file's own directory*, producing `apps/auth/apps/auth/prisma/schema.prisma`.

**Fix**: paths inside each `prisma.config.ts` are now relative to the config file (`prisma/schema.prisma`, `prisma/migrations`), and every script passes `--config` instead of `--schema`. Verified — all four generate scripts and all three `migrate status` scripts now resolve correctly, each correctly scoped to its own namespace:

```
Loaded Prisma config from apps\auth\prisma.config.ts.
Prisma schema loaded from apps\auth\prisma\schema.prisma.
Datasource "db": PostgreSQL database "pg", schemas "auth" at "localhost:5432"
```

This mattered more than "migrations are blocked": Prisma 7 also removed `--from-url` from `migrate diff`, so the config file is now the only way to reach most schema tooling.

Added along the way: `migrate dev`/`deploy` scripts for `transaction` (which owns tables but had none), and `migrate:status:*` for all three.

**The dashboard is guarded, not merely undocumented.** Omitting the `migrations` block does *not* stop Prisma — it falls back to a default `prisma/migrations` path, which I confirmed by running `migrate status` against the dashboard config and watching it proceed. Since the dashboard's schema spans all three namespaces with no migration history, `migrate dev` there would try to author one migration covering all 29 tables and offer to reset the shared database. So `apps/dashboard/prisma.config.ts` now throws on any `migrate` invocation:

```
apps/dashboard never runs migrations - it owns none of its tables.
Migrate from the owning app instead:
  npm run prisma:migrate:dev:auth …
```

`generate` still works there normally.

**Baselining — done.** The dev database was reset and each app now has an initial migration:

| App | Migration | Tables |
|---|---|---|
| `auth` | `20260818185352_init` | 7 |
| `config` | `20260818185412_init` | 9 |
| `transaction` | `20260818185415_init` | 13 |

All three report *"Database schema is up to date!"*

### D10.1 — Three apps sharing one database collided on migration history

Creating those migrations surfaced a problem that only appears in this architecture. **Prisma puts `_prisma_migrations` in the connection string's default schema**, and none of the three URLs specified one — so all three landed on `public._prisma_migrations`, sharing a single history table.

The result: after `auth`'s migration applied, running `config`'s refused to proceed —

```
The following migration(s) are applied to the database but missing from the
local migrations directory: 20260818185230_init
We need to reset the following schemas: "config"
```

Each app saw the *other* apps' migrations as foreign history and wanted to reset to recover. With three apps this never converges — whichever ran last would always want to wipe.

**Fix**: each app's connection string now carries `&schema=<its own schema>`, which puts its migration history inside its own namespace:

```
auth         → auth._prisma_migrations
config       → config._prisma_migrations
transaction  → transaction._prisma_migrations
```

Verified: all three migrations applied in sequence with no reset prompt, three separate history tables exist, and all 29 tables are present.

The dashboard's URL deliberately has **no** `schema` param — it never migrates, so it has no history to place, and leaving it unset keeps it neutral across all three namespaces. Runtime is unaffected either way: with `multiSchema`, Prisma fully qualifies every table name, so the search path doesn't influence queries. Confirmed by running the dashboard against the rebuilt database — `POST /login` correctly reached `auth.User` and returned `401 Invalid email or password`.

> Worth knowing if a fourth app is ever added against this database: it needs its own `&schema=` too, or it will collide the same way.

> **Regressed and re-fixed, 2026-09-01.** `apps/config/.env.local` and `.env.example` were found carrying `&schema=auth`, copied from the auth app - putting config's CLI back on `auth._prisma_migrations`. `prisma migrate status` for config duly reported auth's four migrations as foreign history and config's own `init` as unapplied; `migrate dev` would have offered to reset, dropping the auth schema. Both files corrected to `&schema=config`, verified by re-running status (*Database schema is up to date*) before applying `20260831153001_base_fee_natural_key`. Runtime was never affected, exactly as this entry predicts - `@@schema()` qualifies every table name - so only the CLI was misled, which is what makes it easy to miss. The hazard is not just a fourth app: **copying an env file between two existing apps re-creates the collision silently.**

### D11 — Legacy's agent/merchant update threw on `email` → **fixed**

`UpdateAgentDetailDto extends PartialType(CreateAgentDto)`, so it carries `email` and `password` — but those columns live on `auth.User`, not `auth.AgentDetail`. Legacy spread the filtered DTO straight into `agentDetail.update({ data: {...dto} })`.

That only appeared to work because the frontend sends `email: null` when untouched, and `DtoHelper.filter` drops nulls. **The moment anyone actually edited an email or password, it threw.** Verified against the real client:

```
ERROR TYPE: PrismaClientValidationError
MESSAGE : Invalid `prisma.agentDetail.update()` invocation:
          data: { fullname: "X", email: "legacy@style.id", ~~~~~ }   ← Unknown argument `email`
```

Both `merchant-detail` and `agent-detail` had it.

**Fix**: the DTOs declare their fields explicitly rather than deriving from the create DTO, and the service splits the payload — `email`/`password` to `auth.User`, everything else to the detail table — inside one transaction. Passwords are argon2-hashed before write. Verified end-to-end: after updating an agent's email *and* password, that agent can sign in with the new credentials.

### D12 — Soft-deleted rows appeared in list endpoints → **fixed**

Legacy's `findAll` / `findAllNames` on both agent-detail and merchant-detail queried without a `deletedAt` filter, so soft-deleted agents and merchants showed up in admin lists and dropdowns. Every query in the ported modules filters `deletedAt: null`, consistent with the rest of the app.

### D13 — Array-body endpoints returned a different error shape → **fixed**

`@Body(new ParseArrayPipe({ items: Dto }))` builds its own `ValidationPipe` with default options, ignoring the global `CustomValidationPipe`. So the two fee-upsert endpoints answered a validation failure with **400 and a prose message**, while every object-body endpoint answered with **422 and a per-field map** — the same class of failure in two shapes for the frontend to handle.

Replaced with `ParseDtoArrayPipe(Dto)` (`shared/pipe/parse-dto-array.pipe.ts`), which passes the shared `validationExceptionFactory`. Both now return:

```json
{ "statusCode": 422, "error": { "code": "VALIDATION_FAILED",
  "fields": { "feeInternalFixed": "...", "feeInternalPercentage": "..." } } }
```

### D14 — `registerWebhook` was fire-and-forget → **fixed**

Legacy's controller called `this.service.registerWebhook(...)` **without awaiting**, then immediately returned 201. A failed write still reported success, and the rejection surfaced as an unhandled promise rejection rather than a response. Now awaited.

### D15 — Aggregate balances excluded PURCHASE while per-holder balances included it → **resolved 2026-10-26 by BalanceSnapshot reads**

> **Resolved in code, 2026-10-26:** dashboard aggregate and per-holder reads now use BalanceSnapshot; the old transaction-type filtering inconsistency no longer exists.

The balance log tables are append-only snapshots: each row carries the resulting `balanceActive` / `balancePending`, so the current balance is simply the newest row.

But the two families of endpoint disagree on which rows count:

| Endpoint | `transactionType` filter |
|---|---|
| `GET balance/merchant/:id`, `balance/agent/:id` | **none** — newest row wins |
| `GET balance/aggregate/*` | only `WITHDRAW`, `TOPUP`, `DISBURSEMENT`, `SETTLEMENT_PURCHASE` |

So if a holder's newest row is a `PURCHASE`, the aggregate reads their *previous* row and reports a stale balance — meaning **the sum of the individual balances will not always equal the aggregate**.

Ported unchanged, because which one is right is a business question and changing it moves numbers already shown on the dashboard. My read: the per-holder version looks correct (a snapshot is a snapshot regardless of what caused it) and the aggregate's filter looks like a leftover. If you agree, deleting `AGGREGATE_TRANSACTION_TYPES` from the three aggregate queries in `balance.service.ts` is the whole fix.

**Related, worth knowing before production**: the two per-holder aggregates use Prisma `distinct: ['merchantId']` with `orderBy: createdAt`. Postgres `DISTINCT ON` requires the ordering to lead with the distinct column, which this doesn't — so Prisma cannot push it down and dedupes **in memory after fetching every matching row**. Fine at current volumes; it degrades linearly with balance-log growth. Legacy left the equivalent `DISTINCT ON` SQL in a comment marked *"TODO: Jangan di hapus => Performance"*, which is the ready-made replacement.

> **Update, 2026-10-19 — this resolves itself, no decision needed, once D22's Step 12 ships.** Per `docs/batch/settlement-batching-implementation.md`: once `balance.service.ts` reads `BalanceSnapshot` instead of the three log tables (the fix D22 is already waiting on), there is no `AGGREGATE_TRANSACTION_TYPES` filter left to write — a snapshot is just a number per holder+bucket, with no transaction-type dimension to disagree about. The plan's own words: "summing snapshot rows removes the question." So the "if you agree" above has effectively already been agreed to by the design that's already written down — what's outstanding is shipping Step 12, not a business call. Left in the Open table below because nothing has shipped yet and the current (dead-table-reading) code still has the inconsistency on paper, even though it's moot in practice per D22.

### D16 — Ordering had no tiebreak → **fixed**

Every "latest row" and listing query ordered by `createdAt` alone. Rows written inside one transaction can share a timestamp, and the winner was then arbitrary. All such queries now order by `createdAt DESC, id DESC` — `id` is monotonic on these append-only tables, so the newest row is picked deterministically.

### D17 — The legacy balance-ledger write path has three defects → **fixed, 2026-10-12**

Found while reading `topup.service.ts` and `withdraw.service.ts` to port the write endpoints. These are in **legacy, in production today** — they are not migration artifacts, and each one affects money.

**1. Balance logs are written outside their transaction (withdraw).**

`WithdrawService.createBalanceLog` is called from inside `this.prisma.$transaction(async (trx) => …)`, but every write inside it uses **`this.prisma.*`, not `trx`**:

```ts
return this.prisma.$transaction(async (trx) => {
  const withdraw = await trx.withdrawTransaction.create({ … });   // in the transaction
  await this.createBalanceLog({ … });                             // NOT in the transaction
});
…
private async createBalanceLog(dto) {
  return Promise.all([
    this.prisma.merchantBalanceLog.create({ … }),   // separate connection
    this.prisma.internalBalanceLog.create({ … }),
    this.prisma.agentBalanceLog.createMany({ … }),
  ]);
}
```

Prisma's `this.prisma` runs on its own connection, so those three writes commit independently. **If the enclosing transaction rolls back, the withdrawal row vanishes but the balance debit survives** — the merchant is permanently charged for a withdrawal that does not exist.

**2. No advisory locks on the topup/withdraw balance chains.**

Both paths read the last balance and then write a new row derived from it, with nothing serializing them. Two concurrent operations on the same merchant read the same baseline and the second overwrites the first's effect — a classic lost update, on balances.

The correct pattern already exists **in the same codebase**, in `purchase.1.api.ts` and `disbursement.1.api.ts`:

```ts
// Serialize shared balance chains to prevent stale baseline reads.
await tx.$executeRaw`SELECT pg_advisory_xact_lock(30, 0)`;              // global
await tx.$executeRaw`SELECT pg_advisory_xact_lock(10, ${merchantId})`;  // per merchant
for (const agentId of agentIds) {                                       // per agent, sorted
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(20, ${agentId})`;
}
```

Note the agent ids are `.sort()`ed there — consistent lock ordering is what stops two transactions deadlocking on each other. Topup and withdraw simply never got this treatment.

The insufficient-balance guard has the same problem: `if (lastBalanceMerchant.balanceActive.lessThan(nominal)) throw` is a check-then-act, so two concurrent withdrawals can both pass it and overdraw the merchant.

**3. `merchantId: withdraw.id` in the withdraw callback.**

```ts
await this.createBalanceLog({
  withdrawId: withdraw.id,
  merchantId: withdraw.id,   // ← transaction id passed as merchant id
  …
});
```

The create path passes `profileBank.profileId` correctly; the callback path passes the withdrawal's own id. So a withdraw settled via provider callback debits **whichever merchant happens to have that id**, not the one who withdrew. This is a plain bug, not a race — worth checking against production data independently of this migration.

**Recommendation**: port these endpoints with all three corrected — locks and transaction scoping applied per the pattern the codebase already uses in its purchase/disbursement paths, and the merchant id fixed. That is not a redesign; it is applying this project's own established pattern to the two places that missed it. Porting them as-is would knowingly reproduce a lost-update race and a rollback hole.

> **Fixed, 2026-10-12 (commits `e7aadc5`, `ddb6778`; "Step 5"/"Step 6" of the balance-ledger work tracked in D22).** Not by porting the legacy pattern — by replacing it with `@app/balance`'s `reserve()`/`post()`, which solves the same three defects more robustly than this entry's recommendation did:
>
> 1. **Transaction scoping** — `reserve()` and `post()` both take the caller's transaction client and refuse a root `PrismaClient` (enforced structurally, not by convention — see D22). A payout now moves the merchant's funds to `RESERVED` inside the same transaction as the disbursement row, before any provider is called.
> 2. **The race** — `reserve()`'s row lock and its balance-sufficiency check are one SQL statement (`SELECT ... FOR UPDATE` with the predicate evaluated after the lock), so two concurrent withdrawals for more than the balance cannot both pass. No advisory locks needed; the lock is scoped to the contended row itself.
> 3. **The wrong-merchant-id bug** — both the purchase and disbursement paths now source the holder id from the row already in hand (`purchase.merchantId`, the disbursement's own `userId`) rather than trusting an id echoed back by the fee service, with an explicit code comment on both sites explaining why that distinction matters.
>
> Verified against the seeded fixtures through a full reserve → complete cycle (merchant `AVAILABLE` 245,000 → reserved 104,000 into `RESERVED` → completed, `RESERVED` back to 0, internal fee credited) and cross-checked by a new nightly job (`d5d7613`) that compares every `BalanceSnapshot` against the signed sum of its own `BalanceEntry` rows — zero drift on 23 entries at time of writing.
>
> **This closes D17's three defects for the live purchase and disbursement paths.** It does not, by itself, finish porting `apps/dashboard`'s own three deferred write endpoints (rows 31–33, 35) — those still need their own implementation using this now-proven pattern. See D22 for what that leaves open, including a consequence of this fix that affects today's dashboard: `apps/dashboard`'s balance module reads tables (`MerchantBalanceLog`/`AgentBalanceLog`/`InternalBalanceLog`) that this change confirms, once more, nothing writes to anymore — the live ledger has moved on to `BalanceSnapshot` entirely.

---

### D18 — Transaction v2 dropped two columns the dashboard exposed → **fixed, breaking for the frontend**

The `transaction_v2` schema (commit `3d7e6cc`) removed two columns the dashboard was reading. Neither showed up as a compile error until `prisma:merge:dashboard` re-ran: the merged schema had gone stale, so the generated client still claimed both columns existed. Worth noting as a pattern — **a stale merged schema turns a breaking change into a silent one**, and the dashboard is the only app that can be wrong this way (§6.1).

**1. `InternalBalanceLog.providerName` — dropped.**

The three balance logs are now uniform: holder id, four nullable transaction FKs, amounts, `transactionType`, audit columns. `providerName` existed only on `InternalBalanceLog`.

`GET balance/aggregate/internal` took a `providerName` query param that fed straight into that column's `where` clause. **The param is removed**, along with `FilterAggregateBalanceInternalDto`.

Said plainly: that filter never did what its name implied. Every `InternalBalanceLog` row carries the running *house* total, so narrowing to one provider and taking the newest match returned the whole internal balance as of that provider's last movement — never that provider's share of it. Two providers could return the same figure, or different figures, purely from who moved last. Removing the param removes a misleading answer, not a working feature.

A genuine per-provider house balance would need a different shape: either `providerName` reintroduced deliberately with per-provider running totals, or a sum over the transaction rows each log entry points at. Both are real work, not a query param.

**2. `TopUpTransaction.metadata` — dropped.**

`metadata` was *kept* on `PurchaseTransaction`, `WithdrawTransaction` and `DisbursementTransaction`, and upgraded there to `@db.JsonB` with the comment `// Store Response Upstream`. It was removed from `TopUpTransaction` alone, which is consistent rather than an oversight: a top-up is a manual bank transfer evidenced by `receiptImage`, with no upstream API call, so there is no provider response to store.

`GET transactions/topup` **no longer returns `metadata`**. The other three listings are unchanged.

**What the frontend has to do**

| Endpoint | Change | Action |
|---|---|---|
| `GET balance/aggregate/internal` (row 24) | `?providerName=` removed | Stop sending it. A stale caller is not an error — Nest ignores unknown query params — so it degrades silently to the unfiltered balance, which is what the filter effectively returned anyway |
| `GET transactions/topup` (row 30) | `metadata` gone from each item | Remove it from the topup row type only. Purchase / withdraw / disbursement keep theirs |

Verified: `tsc` clean on all four apps, `eslint` clean on both touched modules, 237 tests passing.

---

### D19 — Transaction v2 reference fields → **fixed on backend and frontend**

Found on 2026-09-01 while auditing this doc against the code. **This is the one to read first.**

`transaction_v2` (commit `3d7e6cc`) replaced the reference-identifier scheme on the transaction models. The dashboard's response DTOs initially kept legacy names, and the mismatch was silent because of the DTO construction cast.

**Why it stayed invisible.** The listing services build their DTO with `new XDto({ ...item } as unknown as XDto)`. That cast is there to bridge Prisma `Decimal`/`Date` against the DTO's `string`, but it also erases any check that the row still *has* the fields the DTO declares. `DtoHelper.assign` copies only keys present on the source, so a dropped column leaves the property `undefined` — and `JSON.stringify` omits undefined properties entirely. The field does not arrive as `null`. It does not arrive at all.

Confirmed by constructing `TopupTransactionDto` from a real v2-shaped row:

```
own keys : id, externalId, referenceId, merchantId, ... reconciliationAt, ...
externalId       = undefined
referenceId      = undefined
reconciliationAt = undefined

JSON: {"id":1,"merchantId":27,"providerName":"MOTIONPAY", ... }   <- all three absent
```

**Backend fix (`050ee0b`, 2026-10-27).** The purchase and disbursement DTOs now expose `systemReference`, `merchantReference`, `providerReference`, and `bankReference`, plus nullable `additionalInfo`. The withdrawal DTO exposes `systemReference`, nullable `providerReference` and `bankReference`, and nullable `additionalInfo`; its schema has no `merchantReference`. Top-up exposes only `systemReference` because that is its only reference field in Prisma. Purchase, disbursement, and withdrawal retain their schema-backed `metadata`; top-up does not. Settlement listings use the purchase DTO and therefore expose the purchase schema references. Nullable Prisma fields are represented as nullable API fields. Derived `totalFeeCut` and nested fee details remain response fields computed from fee rows, not transaction table columns.

The old `externalId` and `referenceId` aliases were removed. There is no lossy mapping: `providerReference` is the provider's `referenceNo`, while `merchantReference` and `bankReference` remain separate canonical fields so operators can distinguish their source.

**Frontend alignment (`b3f7efc`, 2026-10-27; rechecked at `457c199`, 2026-11-02)**

| Endpoint | Row | Canonical fields consumed by the frontend |
|---|---|---|
| `GET transactions/purchase` | 29 | `systemReference`, `merchantReference`, `providerReference`, `bankReference` |
| `GET transactions/topup` | 30 | `systemReference` only |
| `GET transactions/withdraw` | 34 | `systemReference`, `providerReference`, `bankReference` |
| `GET transactions/disbursement` | 36 | `systemReference`, `merchantReference`, `providerReference`, `bankReference` |
| `GET settlement/settled` / `unsettled` | 37, 38 | Purchase reference fields |

These are **rendered table columns**, not incidental type fields. Frontend transaction and settlement types, tables, and CSV exports now use the canonical fields above; nullable provider/bank references render as empty placeholders. The reconciliation page still uses its own `externalId`/`referenceId` contract and remains out of scope per D5.

`reconciliationAt` was removed from the dashboard transaction DTOs in the 2026-10-26 cleanup; frontend purchase, disbursement, withdrawal, and legacy settlement columns that still read it now render blank and should be removed. The separate reconciliation module is out of scope.

**The rename**

The new scheme is SNAP-aligned, which is the point of it — see `docs/snap-standardization.md`:

| v2 column | Comment in schema | Was |
|---|---|---|
| `systemReference` | *Our System Reference No* | `code` / `orderId` |
| `merchantReference` | *partnerReferenceNo (SNAP)* | ? |
| `providerReference` | *referenceNo (SNAP)* | `externalId` |
| `bankReference` | *reff id from bank* | — (new) |
| `additionalInfo` `JsonB` | *Store NMID, RequestID, anything bank/upstream* | absorbs `nmid` |

The backend DTOs expose the applicable fields from Prisma directly, and frontend response types and consumers now match them. Keep the endpoint-specific field set above; withdrawal has no `merchantReference`, and top-up has no provider/bank references.

**Also worth fixing, separately**: the `as unknown as XDto` cast is what let a schema change reach production shape unnoticed. Mapping the fields explicitly — or typing the DTO constructor against the Prisma row — would have turned all of this into compile errors, which is how the two in D18 were caught. Those two were caught *only* because they were used in a `where` clause or a typed property access, not in the DTO.

---

### D20 — `BaseFee.code` dropped from the config schema → **fixed; response unchanged, nothing for the frontend**

Recorded because the DTO now declares a field the schema does not have, and that looks like the D19 bug rather than a deliberate choice.

`config.BaseFee.code` held `PROVIDER_PAYMENTMETHOD_TRANSACTIONTYPE` as one pre-joined `@unique` string. It was dropped (migration `20260831153001_base_fee_natural_key`) and replaced by a real constraint on the three columns it was built from:

```prisma
@@unique([providerName, paymentMethodName, transactionType])
```

The column only ever *looked* like a constraint. Nothing checked that `code` agreed with those three fields, so one typo would have created a second row for a triple that is supposed to be unique — and `ProfileProviderService` resolves a merchant's provider through exactly that triple.

**`BaseFeeDto.code` is preserved**, derived in the constructor from the three fields. `GET fee/config` (row 19) and `GET config/merchant/:id` (rows 20–23) return the same shape as before, and `config-merchant`'s "configured first, then by code" sort still works. Nothing to do on the frontend.

The two `orderBy: { code: 'asc' }` clauses became `[{ providerName }, { paymentMethodName }, { transactionType }]` — the same ordering, since the string was built in that order.

> Do not "tidy up" the derivation by deleting `code` from the DTO. It is what keeps rows 19–23 non-breaking; the column is gone, the response field is not.

---

### D21 — Withdrawal listing is aligned; dashboard write behavior and approval semantics remain open → **settled 2026-11-30: contract decided, create, approve and reject built**

> **Settled 2026-11-30 (B6, B7).** The questions below are answered as follows:
> - **`withdrawMethod` vs `paymentMethodName`:** the request uses `paymentMethodName`, `TRANSFERBANK` or `USDT`. Those are the name and values the listing already returns and the frontend already compares against, so a request and the row it creates use one name.
> - **`bankName` vs `bankCode`:** the request sends `bankCode`, the `name` from `common/div?div=BANK`. A display name changes when a bank is renamed; the code is what the row stores.
> - **`accountHolderName`:** optional, and recorded as sent. Nothing checks it against the bank.
> - **`approvalMethod`:** required. `MANUAL` settles the reservation. `API` is refused (422 `NOT_IMPLEMENTED`) until B31 builds provider payouts for withdrawals.
> - **The ids:** `withdrawalId` is the numeric `id`, accepted as a number or a numeric string.
> - **Rejection:** releases the reservation, since create now reserves. It is not status only, as row 41 once said.
> - **The fee direction, from §7:** added on top, as for a disbursement. `netNominal` is `nominal` plus fees, and that is what is reserved.
>
> The full contract and the frontend changes are in the 2026-11-30 (second change) block. What follows is the history.

> **Current status, 2026-11-02.** The read-side mismatch described below is resolved: frontend commit `b3f7efc` reads `paymentMethodName`, `accountHolderName`, `accountNumber`, and `bankCode`, and disables API approval for `paymentMethodName === USDT`. The dashboard still has no create-withdraw route; approve/reject remain stubs, and `StatusWithdrawalDto` does not implement `approvalMethod`. The historical “Approve via API never disables” symptom is fixed on the listing. Do not treat the create request shape or approval mode as a working backend contract yet.

Found 2026-09-13 auditing this doc against the frontend. Opposite direction from D19/D18 (backend changed, frontend hadn't caught up): here the **frontend** shipped ahead of the backend. Commit `39fd47b` ("feat: change withdraw flow, add bank transfer and usdt withdraw. new withdraw approval for admin") reshaped the withdrawal create/approve flow and how the listing page reads it. Affects rows 34, 35, 40; row 41 (reject) is untouched.

**What changed, frontend-side:**

| Frontend type | New field | Purpose |
|---|---|---|
| `CreateWithdrawal` (row 35 request) | `withdrawMethod: "BANK" \| "USDT"` | Which rail the payout uses |
| | `bankName?`, `accountNumber?` | Required when `withdrawMethod` is `BANK`; both omitted for `USDT` |
| `StatusWithdrawal` (row 40 request) | `approvalMethod?: "API" \| "MANUAL"` | How the admin clears this one — an automated payout call, or the admin transfers the funds themselves and marks it done |
| `TransactionWithdrawalDto` (row 34 response) | `withdrawMethod`, `bankName`, `accountNumber` | The listing page reads `record.withdrawMethod` to disable the "Approve via API" button for USDT rows |

**USDT collects no wallet address anywhere, by design.** The crypto tab's form asks only for `nominal`; the payout address is exchanged with the admin outside this system entirely, which is exactly why USDT withdrawals are locked to `MANUAL` — the "Approve via API" button is disabled with an explanatory tooltip ("USDT withdrawals require the admin's crypto wallet address to be exchanged with the merchant/agent first...") whenever `withdrawMethod === "USDT"`. Nothing missing here; this is the feature working as designed.

**What the backend has today: none of it.** `WithdrawTransaction` has no `withdrawMethod` column and nothing distinguishing a bank payout from a crypto one. The closest existing columns are `recipientName` / `recipientAccount` / `recipientBankCode` / `recipientBankName` — added alongside `bankReference` for the disbursement/recipient work (§2.3) — which overlap in *purpose* with `bankName`/`accountNumber` but not in *name*, and there's no enum anywhere for BANK vs. USDT.

`StatusWithdrawalDto` (the row 40 stub, `apps/dashboard/src/modules/withdraw/dto/status-withdrawal.dto.ts`) still declares only `withdrawalId`. Sending `approvalMethod` alongside it isn't rejected — `CustomValidationPipe` runs with `whitelist: true` but not `forbidNonWhitelisted`, so class-validator silently strips unknown properties rather than 422ing the request — but the field also isn't recorded anywhere, since the stub handler ignores its body regardless (D17). No frontend-visible symptom there today; it will matter the moment row 40 stops being a stub, since `API` vs `MANUAL` changes what that handler has to do.

**Historical symptom, fixed in frontend commit `b3f7efc`.** The earlier listing checked `record.withdrawMethod`, which the backend did not return. The current frontend uses `paymentMethodName === USDT`. The remaining D21 gap is the unimplemented dashboard write API and approval semantics, not the listing guard.

**This needs your call before rows 35/40 can be built for real**, on one question: does `withdrawMethod` reuse the existing `recipientName`/`recipientAccount`/`recipientBankCode`/`recipientBankName` columns (renaming or repurposing them, plus adding a method enum), or does the schema need dedicated `withdrawMethod`/`bankName`/`accountNumber` columns of its own? The existing four columns already look built for a payout destination — worth checking whether they were sized for exactly this before adding new ones next to them.

**Not yet implemented**, pending that decision — tracked separately from D17 since it's a schema/shape question independent of the balance-ledger correctness issues D17 covers, even though both gate the same two endpoints.

> **Frontend work done, 2026-09-13 (commit `bbdd1ae`, "fix: complete withdrawal CSV export and validate bank account number format").** Two follow-on gaps this entry's own audit turned up (recorded in the frontend's `api-audit-findings-2026-09-13.md`, §2–3) are now fixed there — ahead of D21 landing, not blocked on it:
>
> - **CSV export completed.** The withdrawal page's "Export CSV" button (`src/pages/transaction/withdrawal/index.tsx`) mapped rows to a plain object before exporting, and that mapping predated `39fd47b` — it never picked up `withdrawMethod`, `bankName`, or `accountNumber`. All three are now included, so the export is already correct for the moment this backend starts populating those fields; nothing left to remember once D21 ships.
> - **Bank account number format validated.** The bank-transfer form's `accountNumber` field previously only checked non-empty. It now enforces `BANK_ACCOUNT_NUMBER_REGEXP = /^\d{8,17}$/` (`src/constants/regular-expressions.ts`) — digits only, 8–17 characters, a range chosen to span every major Indonesian bank rather than one fixed length — with a localized error message in both `en-US` and `id-ID`. Client-side only; a matching server-side `@Matches` rule is still open, same as every other piece of validation D21 will need once the schema question is settled.
>
> Neither change touches what's actually open in this entry — the schema still has no `withdrawMethod` column, row 34 still can't tell the listing page which withdrawals are USDT, and the "Approve via API" button still can't disable itself for one (the live symptom two paragraphs up). Both fixes are frontend-only follow-through on gaps its own code review found, not progress on D21's open question.

> **Backend schema update, 2026-09-30 (commit `883a2cb`, "Name payout destinations the way the profile tables already do").** This answers half of the question this entry asked two paragraphs up — "does `withdrawMethod` reuse the existing `recipientName`/`recipientAccount`/`recipientBankCode`/`recipientBankName` columns?" — though not by that commit setting out to answer it; it's a side effect of unrelated cleanup (see D23, which covers why this same commit is also urgent for a different reason).
>
> `WithdrawTransaction`'s three renamed to `accountHolderName`/`accountNumber`/`bankCode`, **all three now nullable**, with the model's own comment stating why: `paymentMethodName` here can be `USDT`, "which has no bank, no account number and no account holder." That is the BANK/USDT discriminator D21 asked for — it already existed as `WithdrawPaymentMethodNameEnum = { TRANSFERBANK, USDT }`, just not under the name `withdrawMethod` the frontend uses, and apparently nobody had connected the two until this pass.
>
> **Still not a full answer, and still nothing `apps/dashboard` can use today** (confirmed: zero files under `apps/dashboard` changed in this range):
> - **Naming mismatch remains.** Frontend wants a field called `withdrawMethod`; the transaction schema calls the equivalent concept `paymentMethodName`. Trivial to alias in the DTO, but someone has to decide whether the dashboard's response field is named after the frontend's existing contract or the backend's existing column — D21's original question, just one layer down.
> - **`bankCode` is not `bankName`.** The frontend's `TransactionWithdrawalDto.bankName` wants a display string ("Bank Central Asia"); the schema stores `bankCode`, a lookup key into `config.Bank` — the same polymorphic-and-not-a-foreign-key column documented on `DisbursementTransaction` (§2.3). Populating `bankName` means a join the dashboard doesn't do today, not a rename.
> - **`approvalMethod` (API vs. MANUAL) still has zero backend representation anywhere** — confirmed by grep across `apps/transaction`, `apps/dashboard`, and every `libs/`. The row-40 stub still only reads `withdrawalId`.
>
> Net effect: the business decision this entry is waiting on just got easier to make (the shape to reuse is now visible), but it's still a decision, not yet a fix, and `apps/dashboard` hasn't started porting it.

> **Update, 2026-10-21 — `apps/dashboard` now exposes the raw columns (fixing D23), but under the schema's names, not the frontend's.** `WithdrawTransactionDto` (row 34) gained `accountHolderName`/`accountNumber`/`bankCode`, nullable, matching the schema exactly. This was done to close D23 (a different entry — the DTO had fallen out of sync with a column rename), not to resolve this one, and it doesn't: the field is still not called `withdrawMethod`, there's still no BANK-vs-USDT enum value in the response (only the raw nullable destination fields, which are merely absent for USDT rather than naming it), and `bankCode` is still a lookup key, not `bankName`. The live symptom on row 34 (the "Approve via API" button never disabling for USDT) is **unchanged** — the frontend's check is `record.withdrawMethod === WithdrawMethod.USDT`, and that field still doesn't exist. What changed is that the raw ingredients D21's eventual fix needs are now visible in one place rather than requiring a schema read to find.
>
> **Unrelated, same day: the withdrawal page's bank dropdown (row 35's UI, `src/pages/transaction/withdrawal/index.tsx`) got a data-quality fix via `common/div?div=BANK`** — it no longer lists the four e-wallet codes as if they were banks (§2.2, row 18). Not part of this entry's scope and doesn't move the naming/discriminator question above; noted here only because it touches the same screen.

---

### D22 — Dashboard snapshot reads shipped on both sides; manual adjustment built → **settled 2026-12-02 (B12)**

> **Update, 2026-12-02: manual adjustment is built (B12), so D22 is settled.** `POST balance/adjustment` writes a `BalanceAdjustment` row per leg and posts its `MANUAL_ADJUSTMENT` entry through `@app/balance`, all in one transaction. `GET balance/adjustment` is the history. Both are SUPER_ADMIN and ADMIN only. The reason is mandatory, and `BalanceEntry.id` goes out as a string. The contract, the guards and the tests are in the 2026-12-02 block at the top of this doc. This is now the way to release a reservation a payout or withdrawal left stranded.

> **Update, 2026-11-30: the dashboard writes to the ledger now, for top-ups and withdrawals (B4–B7).** It posts through `@app/balance`'s `BalanceService`, the one writer, rather than a copy:
> - a top-up approval: `TOPUP_APPROVED`;
> - a withdrawal: `PAYOUT_RESERVED` on create, then `PAYOUT_COMPLETED` on a manual approval or `PAYOUT_FAILED` on a rejection.
>
> To make that possible, `post()` and `reserve()` take a structural `BalanceWriteTx` that both apps' generated clients satisfy, instead of `apps/transaction`'s client type. That is the "widen this alias" `balance.type.ts` anticipated, so the adjustment endpoint has nothing left to unblock on the typing side. **Manual adjustment is still unbuilt.** It is now also the only way to correct a withdrawal row with no reservation, which the approve and reject routes refuse.

> **Update, 2026-10-26:** the read migration has landed. checkBalanceAgent() currently filters holderType: MERCHANT and must be corrected to AGENT; the admin adjustment/profit and deferred write endpoints remain unimplemented.

> **Update, 2026-11-02:** backend read endpoints now return `balanceActive`, `balancePending`, and `balanceReserved` from `BalanceSnapshot`. Frontend `balance.type.ts` still declares only the first two as numbers and uses `agentUserId`/`merchantUserId` rather than the backend's `agentId`/`merchantId`; balance cards/lists/details still render only active and pending. The agent detail query still filters `holderType: MERCHANT`. Admin profit/manual-adjustment APIs and transaction write APIs remain absent. Step 12 is therefore partial, not pending wholesale.

> **Update, 2026-11-05 — the agent holder-filter bug is fixed; one more thing clarified, one new risk found elsewhere.** Pulled 14 more backend commits (`503a602..7d9a6c3`).
>
> - **`checkBalanceAgent()` now filters `holderType: AGENT`** (commit `b93f9b8`, "Read agent balances from the agent's own snapshot rows"). Confirmed by reading the diff directly — this is the exact fix the 2026-10-26/11-02 updates above called out as a backend blocker. The commit message is worth quoting, since it's the sharpest statement yet of why this class of bug matters: *"It failed silently, which is why it survived... agent id usually matches an existing merchant: the endpoint returned that merchant's available, pending and reserved figures under the agent's name. No error, no empty result, just somebody else's money."* All five `balance.service.ts` methods now query the correct holder type — row 28 updated in §2.3. Backend also flagged, in the same commit, that `apps/dashboard` still has zero spec files anywhere, so nothing currently guards against this exact mistake recurring on the next method added to this file.
> - **The "admin profit view" from D22's earlier update isn't fully missing — the data endpoint already exists, under a different name.** `GET balance/aggregate/internal` (row 24) already returns `balanceActive`/`balancePending`/`balanceReserved` for the `INTERNAL` holder — which *is* "the house's profit, pending vs. settled, shown separately," the exact shape the design docs ask for. What's actually missing is (a) a frontend screen presenting it that way, and (b) real role enforcement: `BalanceController`'s `@CheckPolicies()` is called bare on every route (confirmed by reading `balance.controller.ts`), so today any authenticated caller — not just `ADMIN`/`SUPER_ADMIN` — can hit it. That's not a new, balance-specific gap; it's D3 (`@CheckPolicies()` is a placeholder everywhere, nothing registers a `PoliciesGuard`), restated in this specific spot because the backend's own docs described it as a balance problem. **Manual adjustment is still fully unbuilt** — no endpoint, no `BalanceAdjustment` writes anywhere.
> - **New, unrelated finding, worth recording even though it has no frontend task**: commit `503a602` ("confirmWithProvider remove") dropped the purchase/disbursement webhooks' re-verification of payment status with the provider, so the settlement claim now trusts `paidAt` and `status: SUCCESS` straight from the callback body with nothing double-checking them against the provider. The backend's own docs audit (`cb14d20`) found and flagged this themselves — not a theoretical concern raised here first. This affects how much the `PENDING→AVAILABLE` move (and therefore every balance figure rows 24-28 show) can be trusted if a callback were ever spoofed or malformed; it does not change any dashboard-facing contract, so there's nothing for the frontend to do, but it's relevant context for D17/D22's "is the money real" question. Flagged here for visibility, not tracked as a separate Decision.
> - **Also worth knowing, no action needed**: the backend's own audit of its `docs/batch/*` guides (same commit) found that Step 15 (dropping the legacy balance-log tables) shipped *before* its own stated safety gate was satisfied — the guide said to wait for a full settlement cycle to run in production first, and that cycle still hasn't happened. It worked out safely only because the three tables were already empty everywhere, which the backend is candid is luck, not the guarantee the original plan promised. Nothing to do about this now (the tables are already gone), just worth knowing the cleanup was faster than its own plan intended.

> **Update, 2026-11-05 (second pass, same day) — the frontend closed its half; this entry is now backend-only.** Frontend commit `f01cb07` (`457c199..f01cb07`, backend still at `7d9a6c3`):
>
> - **`balance.type.ts` now matches the backend exactly**: `balanceActive`/`balancePending`/`balanceReserved` typed as wire strings keyed by `agentId`/`merchantId`, propagated through every consumer — home balance cards, merchant/agent list and detail pages, and the withdrawal balance display. Rows 24-28 in §2.3 updated to ✅; no frontend action remains on any of them.
> - **The admin profit view is built**, not just available: a new `ProfitOverview` card on Home, admin-only, showing Settled/Unsettled/Reserved/Total, reusing row 24's existing query (no new request). Closes the gap this entry's previous update described as "a frontend screen away from done."
> - **What's left is exactly one thing**: the manual balance-adjustment (write) endpoint. No `BalanceAdjustment` table writer exists anywhere in the backend. Per the design docs, it needs a mandatory adjustment reason, a visible audit history, and `BalanceEntry.id` (a `BigInt`) serialized safely as a string. This is now the only open item under D22 — moved to backend-only in the Open-decisions table above.

The discussion below records the earlier findings and design history; use the dated updates above for current status.

Found 2026-10-01, cross-checking `.env` and `apps/dashboard` against the rest of the repo for this pass. **D17 undersold the size of this problem.** D17 reads as "the dashboard's 3 deferred write endpoints need their balance-ledger bug fixed before porting." That's still true, but it turns out the *entire* balance-ledger write path — for every transaction type, including ones already live and moving real money — doesn't exist in the current codebase at all.

**What's live today, and doesn't touch a balance row.** `apps/transaction`'s purchase and disbursement paths now have real provider integration (MotionPay QRIS and Transfer/Biller, per the `f5068f1`/`78104cc`/`5546842`/`f6f8841` commits) — these are working features processing real settlements. Both webhook handlers carry the identical comment, verbatim:

```ts
// TODO(balance-ledger): on SUCCESS, append MerchantBalanceLog /
// AgentBalanceLog / InternalBalanceLog rows inside one transaction with
// advisory locks. Blocked on D17 in docs/dashboard-migration.md.
```

(`apps/transaction/src/api-v1/purchase/purchase.webhook.service.ts:209-210`, `.../disbursement/disbursement.webhook.service.ts:202-206`.) Confirmed by grep: **no code anywhere in `apps/transaction` or `apps/config` writes to `MerchantBalanceLog`, `AgentBalanceLog`, or `InternalBalanceLog`.** These three tables — the ones `apps/dashboard`'s balance module (rows 24–28) reads from — have no writer in the current repo. Whatever they contain is either empty or a frozen snapshot from before this gap opened, not a live figure.

**The good news: the replacement already exists, just unused.** Two commits since the last pass — `1b47594` ("Balance Library Template") and `1f334d7` ("Post balance movements through one shared service") — added `libs/balance` (`@app/balance`), a real, carefully-built implementation of exactly what D17 asked for:

- **`BalanceEntry`** (immutable, append-only ledger rows) + **`BalanceSnapshot`** (one row per `(holderType, holderId, bucket)`, folded via `INSERT ... ON CONFLICT DO UPDATE SET amount = amount + EXCLUDED.amount` — an atomic increment, not a read-modify-write).
- **`reserve()`** locks the snapshot row with `SELECT ... FOR UPDATE` *and* checks the amount predicate in the same statement, so Postgres re-evaluates the qual after acquiring the lock — two concurrent withdrawals for more than the balance cannot both pass. This is D17's point 2 (no advisory locks, check-then-act) solved, and arguably more robust than the advisory-lock pattern D17 recommended, since the lock is scoped to the row in contention rather than a global/per-holder key the caller has to remember to take.
- **`post()`** takes the caller's transaction and refuses a root `PrismaClient` (`assertTransactionClient`) — D17's point 1 (writes escaping their transaction) is structurally impossible to reproduce with this API, not just fixed by convention.
- Idempotent via a unique constraint on `(holderType, holderId, bucket, reason, sourceType, sourceId)` — a replayed webhook or a double-clicked approve button hits `P2002` instead of double-crediting.
- **Bucket model is richer than the dashboard's current `balanceActive`/`balancePending` pair**: `BalanceHolderTypeEnum` is `INTERNAL`/`AGENT`/`MERCHANT` (matches rows 24–28 exactly), but `BalanceBucketEnum` is `PENDING`/`AVAILABLE`/`RESERVED` — a `RESERVED` bucket for funds held against an in-flight payout, which `balanceActive`/`balancePending` has no equivalent for.

**But it has zero callers.** Confirmed by grep across every app: nothing imports `@app/balance`. The library is complete, tested-looking, well-documented infrastructure sitting unused — D17's "Not yet implemented, pending that decision" is still accurate, except the thing pending isn't really a *decision* anymore (the three defects are already solved, by a better pattern than the one D17 proposed). What's pending is wiring it into `purchase.webhook.service.ts`, `disbursement.webhook.service.ts`, and, once built, the dashboard's own topup/withdraw write endpoints (rows 31–33, 35, 40, 41).

**What this means for rows 24–28 today**: no change needed to the routes or DTOs — they're still ✅ correct contracts. But every number they return is 0 (or stale) in any environment where real transactions are flowing, which is a materially different and more urgent problem than "the dashboard can't yet write balances for its own deferred endpoints." Flagged on each of those rows in §2.3.

**When `@app/balance` is wired in, rows 24–28 will need a follow-up pass regardless of D17**: the response shape will need to either add a `balanceReserved` field or restructure around the three-bucket model, and `BalanceService` in `apps/dashboard` will need to read from `BalanceSnapshot` instead of the three old Log tables. Worth doing that migration in the same change that wires up the writers, rather than shipping writers to tables the dashboard has already moved off of.

**Recommendation**: treat this as a priority/sequencing call, not a design question — the design is done and looks sound from reading it. The open question is which path gets the shared library wired in first: the live purchase/disbursement webhooks (real money, already shipping, currently silently not tracking balance), or the dashboard's deferred topup/withdraw writes (not live yet, lower urgency by comparison). Either order eventually needs both.

> **Update, 2026-10-12.** Checked again after pulling the latest `dev` commits. Two things changed, neither of which is the wiring itself:
>
> - **The library had a bug that would have blocked wiring it in at all — now fixed (commit `3150b7d`, "Seed balance fixtures, and fix the root-client guard").** `assertTransactionClient()`'s guard checked `'$transaction' in tx` to detect and reject a root `PrismaClient`. Measured against Prisma 7.8: the interactive-transaction client's proxy *also* exposes `$transaction` at runtime even though its type omits it — only `$connect` actually discriminates root from transaction-scoped. So the old check would have thrown "a root PrismaClient was passed" on every call, including correct ones, making `post()`/`reserve()` unusable from inside a real `prisma.$transaction(...)` block. This was never exercised against a live transaction client until this change — which is itself informative: the library sat for two weeks looking finished without anyone having actually run it inside the context it's built for.
> - **It now has its first caller — but only in the dev seeder, not production.** `apps/transaction/prisma/seed/transaction-dev.seed.ts` now calls `BalanceService.post()`/`.reserve()` directly to write `BalanceEntry`/`BalanceSnapshot` fixture rows (commits `a58cd75`, `3150b7d`). The dedicated balance-migration seed step was dropped in favor of this. **It does not seed the old `MerchantBalanceLog`/`AgentBalanceLog`/`InternalBalanceLog` tables at all anymore.** Those are what `apps/dashboard`'s balance module (rows 24–28) still reads from — so as of this commit, a **freshly-seeded local dev database** shows zero balances on those rows too, not only a production one. The "every real environment" framing above now includes dev.
> - `purchase.webhook.service.ts` and `disbursement.webhook.service.ts` still carry the identical `TODO(balance-ledger)` comment, unchanged by any commit in this range (confirmed by diff, not just re-grep) — still zero callers in any live request path.

> **Update, 2026-10-13 — the wiring happened. This entry's title is no longer accurate for the live payment paths; it's now accurate for `apps/dashboard` specifically.** Four more commits landed (`e7aadc5`, `ddb6778`, `d5d7613`, plus the empty `apps/settlement` scaffold in `e7c215b`, unrelated). Checked again, properly this time — grep, not just a diff of file names:
>
> - **The `TODO(balance-ledger)` comments are gone.** Both `purchase.webhook.service.ts` and `disbursement.webhook.service.ts` now call `balanceService.post()`/`.reserve()` for real. Purchase credits merchant/internal/agent legs into `PENDING` on a successful QRIS capture. Disbursement reserves the merchant's funds into `RESERVED` *before* calling the provider, then on the webhook completes the reservation (crediting internal/agent fees into `AVAILABLE`) or returns it in full on failure. This is the fix that closes D17 (see that entry) — not a decision anymore, a shipped implementation.
> - **Verified, not just asserted.** `ddb6778`'s commit message walks through a fixture run end to end: `mAVAIL 245,000.00 → reserved 104,000.00 into mRESV → completed, mRESV back to 0.00, INTERNAL fee credited 7,500.00 → 9,500.00`. A new nightly job (`d5d7613`, `apps/transaction/src/balance-verification`) independently cross-checks every `BalanceSnapshot` against the signed sum of its own `BalanceEntry` rows and reports drift without writing anything — run against the fixtures, zero drift on 23 entries.
> - **`apps/dashboard` itself is still untouched, except for a schema regeneration** (see D23 — the same regen that incidentally fixed that entry's crash risk happened here, as a side effect of an unrelated `auth`/`Role` migration). None of `apps/dashboard/src/modules/{topup,withdraw,balance}` changed. Concretely, that means:
>   - Rows 31–33 and 35 (the dashboard's own deferred topup/withdraw writes) are **still stubs**. The pattern they need now has a proven, live reference implementation to copy (disbursement's reserve/complete/fail), which removes the design uncertainty D17 used to represent — what's left is implementation work, not a decision.
>   - **Rows 24–28 are now in a worse spot than "zero because nothing posts yet."** `apps/dashboard`'s balance module still reads `MerchantBalanceLog`/`AgentBalanceLog`/`InternalBalanceLog` — confirmed, again, that nothing in the entire repo writes to those three tables. The live ledger isn't "about to" move to `BalanceEntry`/`BalanceSnapshot` — it already has, for every transaction type that's live. These rows will return stale or zero figures **permanently**, not provisionally, until `apps/dashboard`'s own balance module is rewritten to query `BalanceSnapshot` by `(holderType, holderId, bucket)` instead.
> - **The three-bucket gap is no longer theoretical.** Real money now sits in `RESERVED` during the window between a payout being initiated and the provider confirming it — `BalanceDto`'s `balanceActive`/`balancePending` pair has no field for that bucket, so a merchant with funds genuinely reserved against an in-flight payout would see them simply missing from any dashboard response built on today's DTO.
> - **D15 is worth re-reading now.** It was "moot until D22 lands, since both read zero today." The backend half of that just stopped being true — purchase now posts real, non-zero `BalanceEntry` rows, with `PURCHASE` excluded from the aggregate query but included in the per-holder one (per D15's original finding). It's still moot *for the dashboard*, since both of the dashboard's queries read the abandoned tables — but the moment rows 24–28 are ported to `BalanceSnapshot`, D15's mismatch becomes a live, user-visible discrepancy on day one if it isn't settled first.
>
> **Recommendation, updated**: the sequencing question this entry asked (which path gets wired first) is answered — the live paths won. The next priority is porting `apps/dashboard`'s balance module to `BalanceSnapshot`, since that's now the only thing standing between rows 24–28 and showing real numbers. Build rows 31–33/35 on the same proven pattern at the same time if the resourcing allows it; there's no longer a reason to sequence them after the balance-read port, since both draw on the same now-stable library.

> **Update, 2026-10-19 — the port already has a written plan; it's Step 12, not yet started.** Read `docs/batch/balance-explained.md` (the mental model) and `docs/batch/settlement-batching-implementation.md` (§"Step 12 — Dashboard") at the user's request, as reference material. Both confirm everything above and add detail worth recording here rather than making anyone cross-reference three documents to rebuild it:
>
> - **The fix is smaller than it sounds.** `balance.service.ts`'s `findFirst` on the three log tables becomes a `findUnique` on `BalanceSnapshot` keyed by `(holderType, holderId, bucket)` — a primary-key lookup replacing an ordered scan, not a rewrite.
> - **This closes D15 too, as a side effect, with no decision needed.** The implementation doc says it outright: "Summing snapshot rows removes the question." `BalanceSnapshot` has no transaction-type filter to disagree about — once both the aggregate and per-holder balance endpoints read it, there is no separate "aggregate excludes PURCHASE" query left to diverge from the per-holder one. D15's "business question for you" has effectively already been answered by this design (sum, don't filter) — what's left is shipping Step 12, not a decision. Updated D15's entry to match.
> - **Two new screens are planned in the same step**, not currently represented anywhere in this doc's inventory because they don't exist yet: an **admin profit view** (`INTERNAL` holder, pending vs. settled profit shown separately, gated `ADMIN`/`SUPER_ADMIN`) and a **manual balance adjustment form** (writes `BalanceAdjustment` + its movement in one transaction, mandatory reason, same two roles, with the adjustment history visible on the same screen — "an adjustment tool without a visible log is how a balance quietly becomes fiction," their words). Worth the frontend knowing these are coming, even though nothing is built yet.
> - **One landmine recorded for whoever builds this**: `BalanceEntry.id` is a `BigInt`, and `JSON.stringify` throws on those — it won't fail at compile time or in a unit test that never serializes, only as a 500 the first time the endpoint is actually called. Convert to string in the DTO. Flagging here so it isn't rediscovered the hard way.
> - **Still nothing started.** Confirmed via `git log` that no commit matching this step exists yet ("`feat(dashboard): read balances from snapshot`" is listed as not-yet-shipped in the implementation doc's own commit-boundary table) — consistent with every check this doc has done so far finding zero changes under `apps/dashboard/src/modules/balance`.

---

### D23 — `apps/dashboard`'s merged schema didn't follow the payout-column rename → **fixed, 2026-10-21**

Found 2026-10-12, re-checking `apps/dashboard` against `apps/transaction` after pulling the latest `dev` commits. This is new since the 2026-10-01 pass — the rename landed 2026-09-30, one day before that pass, but in a part of the schema that pass didn't have reason to re-check.

**What changed, and where.** Commit `883a2cb` ("Name payout destinations the way the profile tables already do") renamed columns on two tables so they'd match `auth.MerchantDetail`/`auth.AgentDetail`'s naming:

| Table | Old column | New column |
|---|---|---|
| `DisbursementTransaction`, `WithdrawTransaction` | `recipientName` | `accountHolderName` |
| | `recipientAccount` | `accountNumber` |
| | `recipientBankCode` | `bankCode` |
| | `recipientBankName` | *(dropped — derivable from `bankCode` via `config.Bank`)* |

The migration (`20260930134813_rename_payout_destination_columns`) is a hand-written `RENAME COLUMN`, specifically to avoid Prisma's default `migrate dev` behavior of treating this as DROP+ADD and destroying every stored payout destination — so the data is safe. The migration's own comment names this doc directly: *"Only `apps/dashboard` ever read [`recipientBankName`] - see docs/engine/dashboard-migration.md."* Worth knowing the doc is being read as a reference by whoever's making these backend changes, not just written for them.

**`apps/dashboard` was not touched.** Confirmed: zero files under `apps/dashboard` appear in the diff between this doc's last update and now. Its merged `prisma/schema.prisma` (built by `prisma:merge:dashboard` from the three source schemas, "DO NOT EDIT," per §3) still declares the old column names for both models, and so does its generated client. That part alone would just be another D19 — stale names, silently absent fields.

**It is not just another D19.** D19's break is silent because the *columns still exist* — the DTO declares a field the query no longer populates, so it comes back `undefined` and the response still serializes. Here, the physical columns are **gone** (`RENAME COLUMN` means the old name doesn't exist anymore, period). Both `withdraw.service.ts` and `disbursement.service.ts` call `findMany()` with no `select` clause, which makes Prisma generate SQL selecting every scalar field in its (stale) model — including the four renamed/dropped ones. Once this migration reaches a Postgres database `apps/dashboard` also queries, every call to `GET transactions/withdraw` (row 34) and `GET transactions/disbursement` (row 36) will throw `column "recipientName" does not exist` (or similar) at the database level — a hard 500, not a response with some fields missing. Row 36 is hit hardest: `DisbursementTransactionDto` explicitly declares and maps all four fields (`recipientName`, `recipientBankCode`, `recipientBankName`, `recipientAccount`) into the API response, so there's no path where this limps along partially working.

**The frontend is not exposed to this directly, and isn't the fix.** Grepped `PG-Dashboard/src` for all four old names: zero hits. The frontend's own `TransactionDisbursementDto`/`TransactionWithdrawalDto` types never declared these fields in the first place, so there's nothing for a frontend dev to update here — this is purely a backend sync step that was missed when the rename shipped.

**Fix, in order:**
1. Re-run `prisma:merge:dashboard` + `generate:dashboard` so the merged schema and generated client match the current `transaction` schema.
2. Update `DisbursementTransactionDto` (`recipientName`→`accountHolderName`, `recipientAccount`→`accountNumber`, `recipientBankCode`→`bankCode`) and decide what happens to `recipientBankName`: either add a `config.Bank` lookup keyed on `bankCode` to derive a display name (matching how the column comment says it's meant to be used now), or drop the field from the response and let the frontend do that lookup itself if it needs the name at all (grep above suggests it currently doesn't).
3. `WithdrawTransaction`'s equivalent columns aren't in the dashboard's `WithdrawTransactionDto` response today (that's D21's gap), but the underlying Prisma model still has to stop referencing the old names or row 34 can't load at all, independent of whether D21 ever gets ported.
4. Re-verify against a database that actually has migration `20260930134813` applied, not just a schema diff — this write-up is from reading the migration and the generated code, not from reproducing the 500 against a live Postgres instance.

> **Update, 2026-10-13 — step 1 happened, as a side effect.** Commit `e7aadc5` (the `machine_principals`/`Role` migration, see D22) re-ran `prisma:merge:dashboard` + `generate:dashboard` for unrelated reasons — confirmed by re-checking `apps/dashboard/prisma/schema.prisma` directly: it now declares `accountHolderName`/`accountNumber`/`bankCode` on both models, with no trace of the old names, and the generated `WithdrawTransaction.ts`/`DisbursementTransaction.ts` regenerated to match (329 and 320 lines changed). **The hard-500 risk this entry opened with is gone.** Step 1 of the fix list above is done, just not on purpose.
>
> **Steps 2 and 3 did not happen — confirmed zero hand-written `apps/dashboard/src` changes in this range.** That downgrades, rather than closes, this entry:
>
> - **Row 34 (withdraw) is now fully clear.** `WithdrawTransactionDto` never declared the renamed fields in the first place (that's D21's separate gap), so there was nothing in its mapping to break. The query now succeeds against the real column names with no code change needed. D23's part of row 34 is done; D19 and D21 still apply there, same as before this entry existed.
> - **Row 36 (disbursement) no longer 500s, but now has a D19-style silent bug instead of a crash.** `DisbursementTransactionDto` still declares `recipientName`/`recipientBankCode`/`recipientBankName`/`recipientAccount`, and `disbursement.service.ts` still builds it via `{...item, ...} as unknown as DisbursementTransactionDto` — a cast that hid this at compile time before, and still does. `item` (the Prisma row) now carries `accountHolderName`/`accountNumber`/`bankCode` instead; the DTO's four old field names end up `undefined` in every response. Lower severity than a 500, but still wrong, and the fix is exactly step 2 above, unchanged.
>
> Net: this entry is no longer urgent. What remains is a contained DTO rename plus a decision on `recipientBankName`'s replacement — a smaller, well-understood piece of the original scope, not tracked separately since it's literally this entry's own step 2.

> **Fixed, 2026-10-21.** Step 2 is done: `DisbursementTransactionDto` (`apps/dashboard/src/modules/disbursement/dto/disbursement-transaction.dto.ts`) now declares `accountHolderName`/`accountNumber`/`bankCode` instead of `recipientName`/`recipientAccount`/`recipientBankCode`. No change needed in `disbursement.service.ts` — it spreads the raw Prisma row (`{ ...item, ... } as unknown as DisbursementTransactionDto`) with no `select`, so once the DTO's field names matched the row's, the existing mapping started working correctly with zero service-level changes.
>
> **`recipientBankName` is dropped, not derived.** The column itself no longer exists under any name (confirmed in schema.prisma — it was removed, not renamed, in the same migration). Deriving a display name would mean a new cross-schema lookup against `config.Bank` keyed on `bankCode` — real new logic, not a DTO/schema alignment, and nothing in `apps/dashboard` does that lookup today (confirmed: no existing bank-code-to-name helper anywhere in `apps/dashboard/src/modules`). Since the frontend never read this field to begin with (re-confirmed: zero references to `recipientBankName` anywhere in `PG-Dashboard/src`), dropping it rather than building a new lookup is the correct scope for this entry — the lookup, if ever wanted, is a separate feature, not a fix.
>
> **`WithdrawTransactionDto` also grew the three fields**, even though D23 never broke it (its DTO never declared the old names). Asked for directly, rather than part of this entry's original scope: the dashboard's withdraw listing (row 34) now exposes `accountHolderName`/`accountNumber`/`bankCode` — nullable, matching the schema (null for USDT, since `WithdrawTransaction`'s columns are nullable where `DisbursementTransaction`'s aren't). This doesn't close D21 — the frontend wants `withdrawMethod`/`bankName` under those names, and a BANK-vs-USDT discriminator isn't exposed here either, both still open — but it means the raw data D21 needs is now visible in the API for the first time, under the schema's own names, for whoever picks that decision up.
>
> Verified: `npx tsc -p apps/dashboard/tsconfig.app.json --noEmit` clean on both files.

---

### D24 — Settlement timing moved to policy; obsolete interval response fields removed 2026-10-26 → **resolved**

> **Resolved in code, 2026-10-26:** this pull removed the obsolete interval fields from both legacy config GET DTOs/services. No frontend migration remains for those response fields.

> **Current status, 2026-11-02:** the frontend no longer sends or reads `settlementInterval`/`lastSettlementAt`, and the backend no longer returns them. The policy configuration page exists only against the frontend mock; `apps/dashboard` has no policy read/write controller. `businessDaysOnly` must stay false/unavailable, and `FOLLOW_UPSTREAM` still depends on an upstream-window resolver. See the batch policy guide and the current frontend task summary.

> **Superseded, 2026-11-13:** the policy controller now exists — `POST` / `GET /merchant/:merchantId/settlement-policy`, under **D32**. The frontend's policy page can move off its mock. `businessDaysOnly` is still refused with a 422, and `FOLLOW_UPSTREAM` still needs a window for the payment's method before it resolves to anything.

Backend work 2026-10-13 → 2026-10-16, commits `4215a4f`, `d4ade10`, `0896962` (plus `476f1c7` and `e1d7be1`, which are the attribution half below). This is the backend's Steps 8–9 in
[docs/batch/settlement-batching-implementation.md](../batch/settlement-batching-implementation.md);
nothing in `apps/dashboard/src` changed, so every effect below is either a
contract change you will feel or a table the dashboard now owns the UI for.

**The model.** `Merchant.settlementInterval` was a single integer — minutes
between settlement runs, defaulting to 120. It cannot express what merchants
actually get, so it is replaced by `settlement.MerchantSettlementPolicy` with
four modes:

| Mode | When a payment becomes available |
|---|---|
| `INSTANT` | the moment the payment succeeds |
| `FOLLOW_UPSTREAM` | once the upstream's own settlement time for that method has passed — **the default** |
| `FIXED_DELAY` | N days after the payment, at one time of day ("T+2, released 10:00") |
| `SCHEDULED` | at set times of day ("06:00, 12:00, 18:00, 23:00") |

#### Historical breaking change — resolved

`CreateMerchantDto.settlementInterval` **no longer exists** (`0896962`).
`CustomValidationPipe` runs `whitelist: true` **without**
`forbidNonWhitelisted`, so a request still sending it gets a **201 with the
field quietly stripped** — no 400, no warning, nothing in a log. If the merchant
registration form still posts `settlementInterval`, it already stopped having
any effect and will not tell you.

There is nothing to send in its place yet: `registerMerchant` now creates a
default policy row itself — `paymentMethodName: '*'`, `mode: FOLLOW_UPSTREAM`,
`effectiveFrom: now()` — in the same transaction as the user and merchant rows.
So the correct frontend change today is to **stop sending the field**, not to
send a mode. A mode selector belongs with the policy screens below.

#### Historical finding — superseded by the 2026-10-26 cleanup

The following describes the pre-cleanup state and is retained for audit history. The current endpoint inventory and the 2026-11-02 status above supersede this finding: the interval fields have since been removed from the dashboard response and frontend usage.

`config-merchant.service.ts` still selects and returns `settlementInterval` and
`lastSettlementAt` ([lines 45–52, 65, 111–112](../../apps/dashboard/src/modules/config-merchant/config-merchant.service.ts:45)),
and `MerchantConfigDto` still declares both ([lines 74, 78, 101, 105](../../apps/dashboard/src/modules/config-merchant/dto/merchant-config.dto.ts:74)).

Those responses are now actively misleading. Registration no longer writes the
column, so **every merchant created from 2026-10-16 onward carries the database
default of 120** regardless of their real terms, and any UI showing "settles
every 120 minutes" is stating something untrue. Step 15 then drops the column
outright, at which point these endpoints break the way D23's did.

Two options, and it is your call which:

- **Strip both fields now.** Breaking for whatever renders them, but it stops
  the API asserting something false, and it is the same work Step 15 forces
  anyway.
- **Leave them until the policy screens exist**, accepting that the number is
  meaningless in the meantime, and do one change that removes the old fields and
  adds the new ones together.

Either way the fields cannot survive Step 15. The second option only defers the
frontend change; it does not avoid it.

#### New tables the dashboard owns the UI for

Five tables now live in a `settlement` Postgres schema, all present in the
merged dashboard schema and reachable from `@dashboard/prisma`:

| Table | What it holds | Who edits it |
|---|---|---|
| `MerchantSettlementPolicy` | per-merchant, per-method terms | **admin, through this dashboard** |
| `UpstreamSettlementWindow` | what each partner published about when *they* pay *us* | **admin, through this dashboard** |
| `BusinessDayCalendar` | holiday overrides, national or per partner | **admin**, once Pakailink is live |
| `SettlementRun` | one unit of scheduled work, claimed by a pod | the settlement app only — read-only here |
| `SettlementBatch` | what one run actually settled | the settlement app only — read-only here |

#### `MerchantSettlementPolicy` — the full shape

```prisma
id                Int       @id @default(autoincrement())
merchantId        Int                                  // auth.User.id, no FK across schemas
paymentMethodName String    @default("*")              // '*' or a PaymentMethodNameEnum value
mode              SettlementModeEnum                   // INSTANT | FOLLOW_UPSTREAM | FIXED_DELAY | SCHEDULED
delayDays         Int?                                 // FIXED_DELAY only
releaseTimes      String[]                             // zero-padded "HH:mm", 24-hour
businessDaysOnly  Boolean   @default(false)            // see the warning below
effectiveFrom     DateTime  @db.Timestamptz(6)
effectiveTo       DateTime? @db.Timestamptz(6)
createdAt/createdBy/updatedAt/updatedBy/deletedAt/deletedBy
@@unique([merchantId, paymentMethodName, effectiveFrom])
```

Per §4.1 and §4.2 of this document, a response DTO types `effectiveFrom` /
`effectiveTo` as `string` carrying ISO 8601 with an explicit `+07:00` offset, and
there is no money on this table.

**`'*'` is a sentinel, not a wildcard search.** `'*'` means "this merchant's
default, every method"; a real method name is an override. It is **NOT NULL**
deliberately — nullable let two default policies coexist for one merchant,
because Postgres treats NULLs as distinct in a unique index, and "most specific
wins" then had no single answer. A form must submit `'*'`, not an empty field.

**Changing a policy means a new row, not an edit.** `effectiveFrom` /
`effectiveTo` exist so changing a merchant's terms today does not rewrite how
last month's batches should have behaved. An edit screen that `UPDATE`s in place
destroys exactly that. Retire the old row by setting `effectiveTo`, then insert
the new one — in one transaction, or a reader can briefly see two active
policies.

#### Validation the schema cannot express — and the backend will throw on

`delayDays` is nullable and `releaseTimes` is an unconstrained array, so the
database will happily accept a `FIXED_DELAY` policy with neither. The settlement
runner then **throws** when it reaches that merchant. These are the real
messages, from
[policy.eligibility.ts](../../apps/settlement/src/policy/policy.eligibility.ts):

| Mode | `delayDays` | `releaseTimes` | Refusal if wrong |
|---|---|---|---|
| `INSTANT` | ignored | ignored | — |
| `FOLLOW_UPSTREAM` | ignored | ignored | `FOLLOW_UPSTREAM needs the UpstreamSettlementWindow for this payment's provider and method` |
| `FIXED_DELAY` | **required**, whole number, ≥ 0 | **exactly one** entry | `FIXED_DELAY needs a whole-number delayDays, got null` · `delayDays cannot be negative` · `FIXED_DELAY needs one entry in releaseTimes, got none` |
| `SCHEDULED` | ignored | **one or more** | `SCHEDULED needs at least one entry in releaseTimes, got none` |

Two more that apply to every mode:

- **Times must be zero-padded 24-hour `HH:mm`.** `"7:00"`, `"24:00"`, `"12:60"`,
  `"10:00:00"` are all rejected: `must be zero-padded HH:mm in 24-hour form, got
  "7:00"`. The form should enforce the same pattern rather than letting a 2am
  batch discover it.
- **`businessDaysOnly: true` refuses outright today**: `businessDaysOnly is set
  on this policy, but the business-day calendar is not implemented`. The holiday
  rules only matter once Pakailink is live and no partner has stated their
  policy yet, so the backend fails loudly rather than silently releasing funds on
  a holiday. **Do not expose that checkbox yet** — ticking it stops that
  merchant settling.

`releaseTimes` order does not matter; the backend sorts it.

#### How a policy is chosen, so a screen can show the one that applies

Most specific first, then effective dating:

```sql
SELECT * FROM "settlement"."MerchantSettlementPolicy"
WHERE "merchantId" = $1
  AND "paymentMethodName" IN ($2, '*')      -- the method, or the default
  AND "effectiveFrom" <= now()
  AND ("effectiveTo" IS NULL OR "effectiveTo" > now())
  AND "deletedAt" IS NULL
ORDER BY ("paymentMethodName" = '*'), "effectiveFrom" DESC
LIMIT 1;
```

An exact method match beats `'*'`. A merchant with no row at all is treated as
`FOLLOW_UPSTREAM` by the runner, so a merchant registered before this landed is
not stranded — but an explicit row is what makes their terms visible and
editable here rather than implied by a default in code.

#### Worked examples, for UI copy and fixtures

A payment captured **2026-10-14 at 23:59** Jakarta, under each mode:

| Policy | Funds available |
|---|---|
| `INSTANT` | 2026-10-14 23:59 — immediately |
| `FIXED_DELAY`, `delayDays: 1`, `releaseTimes: ["10:00"]` | 2026-10-15 10:00 |
| `FIXED_DELAY`, `delayDays: 0`, `releaseTimes: ["10:00"]` | 2026-10-14 10:00 — already past, so immediately |
| `SCHEDULED`, `["06:00","12:00","18:00","23:00"]` | 2026-10-15 06:00 — past the last batch, rolls to tomorrow |
| `FOLLOW_UPSTREAM`, MotionPay QRIS | 2026-10-15 15:00 |
| `FOLLOW_UPSTREAM`, MotionPay E-Wallet | 2026-10-17 23:59:59.999 |

Two behaviours worth reading twice:

- **`FIXED_DELAY` counts calendar days, not 24-hour multiples.** T+1 at 10:00
  means tomorrow at 10:00 whether the payment was at 00:01 or 23:59. A merchant
  paid at 23:59 does **not** wait until the day after.
- **A payment landing exactly on a `SCHEDULED` batch time goes out in that
  batch**, not the next one.

#### `UpstreamSettlementWindow` — several rows per method is normal

```prisma
id, providerName, paymentMethodName
label                String        // "DAILY", "BATCH_1", "BATCH_2"
windowStart          String        // "18:00"   — not consumed yet, see below
windowStartDayOffset Int  @default(0)   // -1 when the window opens the previous day
windowEnd            String        // "12:00"   — not consumed yet
settlementOffset     Int           // 0 same day, 1 = H+1, 3 = H+3
settlementTime       String?       // "15:00", or null when the partner gives no time
businessDaysOnly     Boolean @default(false)
timezone             String  @default("Asia/Jakarta")
effectiveFrom/effectiveTo + the audit six
@@unique([providerName, paymentMethodName, label, effectiveFrom])
```

**Teleanjar settles batch 1 at 13:00 and batch 2 at 19:00, both in force from
the same date** — which is why `label` is in the unique key. A screen assuming
one window per provider + method will not fit them, and the backend will reject
the second row if `label` is left blank on both.

**`settlementTime: null` means end of day, not start.** MotionPay's E-Wallet is
published as "H+3" with no hour; releasing at 00:00 on H+3 would pay the merchant
before the upstream plausibly paid us, so the backend assumes 23:59:59.999.
Worth saying in a tooltip if the field is editable, because "no time" reading as
"latest" is not the obvious interpretation.

**`timezone` is the partner's, not ours.** A partner publishing a schedule in
their own timezone is theirs to state; the day arithmetic for that window is
done in it. Everything on `MerchantSettlementPolicy` is `Asia/Jakarta`, with no
timezone column, because a merchant's terms are a local contractual matter.

**`windowStart` / `windowEnd` are recorded but not yet read.** Eligibility
derives the release moment from the payment's own calendar day plus
`settlementOffset`; choosing *which* window a payment falls into is deferred,
because the boundary rules are still open questions with the partners — Teleanjar
has 18:00 appearing in both batches and 12:00:01–12:00:59 belonging to neither.
Seeded rows carry `"00:00"` for both to mean "the full day"; writing MotionPay's
own `"23:59"` would silently drop the final minute under the half-open
`[start, end)` convention the column documents.

Seeded so far: MotionPay QRIS (T+1, 15:00) and MotionPay E-Wallet /
`DIRECTEWALLET` (H+3, no published time). Partner facts and the questions each
one leaves open are in
[docs/accounting/upstream-settlement-schedules.md](../accounting/upstream-settlement-schedules.md).

#### `SettlementRun` / `SettlementBatch` — read-only here

For the batch-history screen (backend Step 12). Neither is written by this
dashboard; both are written by `apps/settlement`.

```prisma
SettlementRun    id, merchantId, paymentMethodName, dueAt, status, claimedBy,
                 claimedAt, finishedAt, failureReason, attempts, createdAt, createdBy
                 status: PENDING | RUNNING | DONE | FAILED
SettlementBatch  id, runId, sweptFrom, sweptTo, transactionCount,
                 grossAmount, feeAmount, netAmount  (all Decimal(18,2)), postedAt
```

- **One run can produce several batches** — the claim is capped at 500
  transactions, so a busy merchant-day loops.
- **A run finishing `DONE` with no batch is normal, not an error.** Most runs for
  most merchants find nothing to settle.
- **`claimedBy` is a pod identity, not a user id.** A free-text hostname that
  changes on every deploy; do not try to resolve it to a person.
- `grossAmount` / `feeAmount` / `netAmount` are money, so per §4.1 they go on the
  wire as plain strings with two decimals — `"1250000.00"`, not a number.
- `sweptFrom` / `sweptTo` are descriptive, derived from what was actually
  claimed. They are *not* the window the claim selected on; the claim selects by
  `batchSettlementId IS NULL`, never by a time range.

#### `createdBy` / `updatedBy` now mean something — including on rows no person touched

Separate backend work (`476f1c7`, `e1d7be1`) fixed attribution across the
engine. Relevant here if any screen shows who changed a record:

- **Ids 1–20 are machine principals, not people.** 1–10 are `SYSTEM` role,
  11–20 `SCHEDULER`. They cannot log in — their stored password is not a valid
  hash. **Real humans start at 21**, which is `superadmin`.
- **Upstream callbacks are attributed per provider**: MotionPay writes as 2,
  Teleanjar 3, Jatelindo 4. So a transaction row last touched by a payment
  notification shows a machine id, not a person, and "MotionPay's callback" is
  the honest label for it.
- **Merchant API writes now carry the merchant's own `auth.User.id`.** They were
  being written as `null` until `e1d7be1` — the guard put the id in CLS under one
  key while the audit extension read another. Rows written before that fix keep
  their `null`, so any UI must render an unattributed row rather than assume a
  name resolves.
- **Do not pass `createdBy` yourself when writing the three admin-editable
  settlement tables.** They are in the dashboard's `AUDITED_MODELS`, so the
  Prisma extension stamps the signed-in admin from the request context
  automatically. Writing it by hand overrides the real actor.

#### What this does *not* change — D22 is still exactly where it was

No file under `apps/dashboard/src/modules/{balance,topup,withdraw}` was touched.
Rows 24–28 still read `MerchantBalanceLog` / `AgentBalanceLog` /
`InternalBalanceLog`, which still have no writer anywhere in the repo.

It does make the port more urgent rather than less. Settlement is the thing that
moves a merchant's money from `PENDING` to `AVAILABLE`, and once Steps 10–11
land, balances will move between buckets on a schedule. `BalanceDto`'s
`balanceActive` / `balancePending` pair has no field for `RESERVED` today; after
settlement is live it will also have no way to express "settled and spendable"
versus "captured but not yet released", which is the distinction merchants will
start asking about the moment their money stops arriving every 120 minutes.

#### One thing we could hand you, if it is useful

`settlementReleaseAt(payment, policy, window)` already computes the exact moment
a given payment's funds become available — the same function the settlement
runner uses, so a "funds available at" column would agree with reality by
construction rather than by a second implementation. It is pure, timezone-correct
in `Asia/Jakarta`, and covered by 51 tests.

It currently lives in `apps/settlement/src/policy/`, so the dashboard cannot
import it. Moving it to a `libs/` package is small work — say the word if a
per-transaction release time is something the UI wants, and it is worth doing
before two implementations of the arithmetic exist.

#### What to do, in order

**Frontend, now — the only thing that is actually broken:**

1. Stop sending `settlementInterval` from the merchant registration form. It is
   already being discarded silently; removing it changes no behaviour, it just
   stops the payload lying.
2. Check whether anything renders `settlementInterval` or `lastSettlementAt`
   from `GET` merchant config. If it does, that number is wrong for every
   merchant created after 2026-10-16 and the field disappears entirely at Step
   15. Flag what you find so the decision below can be made with the full list.

**You — one decision, then one scheduling call:**

3. **Decide** whether `config-merchant`'s read DTOs drop `settlementInterval` /
   `lastSettlementAt` now or at Step 15. Dropping now is a small breaking change
   and stops the API asserting something untrue; deferring means one combined
   change later, with a wrong number shown until then.
4. **Sequence** the policy admin screens. Nothing settles on the new schedule
   until backend Step 11, so there is real slack — but every merchant registered
   between now and then gets a default `FOLLOW_UPSTREAM` policy that nobody can
   see or change through the UI.

**Backend, already done, listed so you can verify rather than trust:**

5. Schema, migration (`20261015074210_settlement_policy_and_windows`), the
   policy row on registration, the MotionPay window seed, and
   `settlementReleaseAt` with 51 tests. The dashboard's merged schema and
   generated client are regenerated, so `@dashboard/prisma` already types all
   five tables — you can start a screen against them today without waiting on us.

**Not in scope of this entry, still open from before:** D22 (port the balance
module off the abandoned log tables) remains the highest-value dashboard work,
and settlement landing makes it more visible, not less.

---

### D25 — `POST /super-admin/base-fee` validated nothing; `BaseFee` gets no migration → **fixed, one request-shape change for you**

> **Settled 2026-11-20 (frontend `e8fc4da`).** The Super Admin > Base Fees screen sends `isActive` as a JSON boolean, and the existing ky error hook shows the `[i].field` 422s. Since `4b60f52` it can also *add* a base fee (D35 #2), and its form's method list uses the same `transactionTypes` rule as the checks below.

Two new endpoints, both `SUPER_ADMIN`-only, and one of them had a bug that made
its most important field inert.

Worth knowing against D3: role enforcement **is** live on this controller. The
class carries `@Roles(ROLE.SUPER_ADMIN)` and `RolesGuard` is registered in
`app.module.ts`, so a token for any other role gets a 403 here rather than being
waved through. D3 still stands for the endpoints that rely on
`@CheckPolicies()`.

| Method | Route | What it is |
|---|---|---|
| `POST` | `/super-admin/base-fee` | Upsert an array of provider-level base fees, keyed on `(providerName, paymentMethodName, transactionType)` |
| `GET` | `/super-admin/base-fee` | The same rows **including inactive and soft-deleted ones** |

**Added 2026-11-09: the read side can now show what the write side sets.**
`BaseFeeDto` carries `isActive` (boolean) and `deletedAt` (nullable Jakarta ISO
string). Additive on every endpoint that serves it, and what each one shows
depends on how it filters:

| Endpoint | Filters | So |
|---|---|---|
| `GET /super-admin/base-fee` | nothing | both vary — this is the configuration view |
| `GET /fee/config` | `deletedAt: null` | **`isActive` varies**, `deletedAt` is always null |
| `GET merchant/:merchantId/config` | `isActive: true, deletedAt: null` | both constant |

The middle row is the one worth reading twice. `/fee/config` never filtered
`isActive`, so it has always returned deactivated fees looking exactly like live
ones — and the routing lookup *does* filter `isActive`, so those rows are
configured and dead. Until this field existed, fixing the switch below changed
nothing anyone could see. If you list fees from `/fee/config`, that listing was
wrong in a way nothing reported, and the fix is to read the new field.

**What you have to change.** `isActive` must be a JSON boolean:

```json
[
  {
    "providerName": "INTERNAL",
    "paymentMethodName": "QRIS",
    "transactionType": "PURCHASE",
    "isActive": false,
    "feeProviderFixed": "1000.00",
    "feeProviderPercentage": "0.7250"
  }
]
```

`"false"` as a string, or leaving the key out, is a 422 naming the field. That is
new, and it is new because the field was previously **discarded before the
service ever saw it**: the array pipe validates with `whitelist: true`, which
strips any property carrying no `class-validator` decorator, and `isActive` had
only a Swagger one. The consequence was invisible from the outside — a create
stored `true` whatever you sent, an update left the stored value untouched, and
both answered 201. If you built an on/off toggle against this endpoint and
concluded it did nothing, that is why.

**The new rejections.** All of these previously returned 201 and then did
something other than what the payload said:

| Payload | Now |
|---|---|
| `[]` | 400 `At least one base fee is required` |
| Two entries with the same provider + method + type | 400 naming the duplicate key — the transaction used to upsert one row twice, later entry winning |
| A `providerName` or `paymentMethodName` not in the config tables | 422 per entry, e.g. `{"[0].providerName": "provider 'MOTIONPAY' is not configured"}` |
| A `transactionType` the payment method does not support | 422, e.g. `{"[0].transactionType": "QRIS supports PURCHASE, not WITHDRAW"}` |

Field keys are indexed as you sent them, and every offending entry is reported
in one response — a screen posting the whole fee table does not have to fix one
row per round trip. Nothing is written when any entry is rejected.

That last row is worth a note: `PaymentMethod.transactionTypes` is an array
column and no constraint relates it to `BaseFee.transactionType`, so a QRIS +
WITHDRAW row used to insert successfully and then match no transaction for the
rest of its life. Same failure mode as a misspelled provider name in the engine
migrations — written, and simply unreachable.

**`GET /super-admin/base-fee` is deliberately wider than `GET /fee/config`.** It
includes soft-deleted and inactive rows, because it backs the configuration
screen behind the upsert: a row it cannot show is a row nobody can repair, and a
tombstone is the only thing that explains an upsert reporting success on a row no
other endpoint returns. `GET /fee/config` is unchanged — `deletedAt IS NULL`,
and still the right call for anything operational. Use the super-admin route only
on the admin fee-config screen.

**Percentages stopped being rounded.** `GET merchant/:merchantId/config` was
converting each `Decimal(8, 4)` rate with `.toFixed(2)` before serialization, so
a stored `0.7250` reached you as `0.7300`. The conversion was never needed and is
gone. No shape change; the values are simply correct now. D4 is the standing
rule: Money is `Decimal(15,2)`, Percentage is `Decimal(8,4)`, and percentages
arrive as four-decimal strings.

**And a decision that affects nothing you call, recorded here so it is not
re-litigated:** `BaseFee` deliberately gets **no** migration, unlike every other
piece of config engine data (§8). Real provider rates are commercial terms from
a signed agreement, and §8's existing reasoning applies exactly — a production
database carrying plausible-but-fictional rates is worse than one carrying none,
because nothing fails loudly; the fees are simply wrong and every settlement
quietly mis-splits. A migration would ship invented numbers. The endpoints above
are how real rates get in. The dev seed's 9 rows stay dev-only.

---

### D27 — a provider could not be created outside development → **fixed; new endpoints, nothing breaking**

`config.Provider` is the table every provider name is checked against.
`BaseFee.providerName` is a real foreign key to it, the settlement-window upsert
validates against it, and `GET common/div?div=PROVIDER` reads it for your
dropdown.

**In production it held exactly one row.** Every writer in the repo:

| Writer | Inserts | Runs in production? |
|---|---|---|
| `20261105200000_provider_and_payment_methods` | `INTERNAL`, and only that | yes |
| `DEV_PROVIDERS` in the config dev seed | MOTIONPAY, TELEANJAR, JATELINDO | **no** — the seed throws under `NODE_ENV=production` |
| the API | nothing | — |

Leaving the commercial providers out of the migration is deliberate: a provider
exists because a contract was signed and credentials were issued, not because
the code knows its name, and a migration would ship partner names regardless.
The problem is that nothing replaced the seed, so on a production database:

- `POST /super-admin/base-fee` answered **422** `provider 'MOTIONPAY' is not
  configured` — and would have hit `BaseFee_providerName_fkey` even without the
  check;
- `POST /super-admin/settlement-window` answered the same 422 (**D26**);
- `GET common/div?div=PROVIDER` came back **empty**, because it excludes
  `INTERNAL`.

So D25's and D26's endpoints were both unusable for any real partner. Measured
on a throwaway database holding only what `migrate deploy` writes, which is the
shape a cutover starts from.

| Method | Route | What it is |
|---|---|---|
| `POST` | `/super-admin/provider` | Upsert an array of providers by name. Activates a partner, and reactivates a retired one |
| `POST` | `/super-admin/provider/retire` | Soft-deletes an array of providers. Refused while any of them still has an active base fee |
| `GET` | `/super-admin/provider` | Every provider, **retired ones included** |

Both are `SUPER_ADMIN`-only and enforced.

**The request is one field:**

```json
[{ "name": "MOTIONPAY" }]
```

`name` must be one of `INTERNAL`, `MOTIONPAY`, `TELEANJAR`, `JATELINDO` — the
`ProviderNameEnum` values. That is the boundary that matters rather than a
formality: there is no table behind a provider name, so the enum is the only
thing asserting this system has an upstream client able to route to it. An
arbitrary string would insert happily, satisfy every foreign key a base fee
needs, appear in your dropdown, and fail at the first transaction.

**The response** carries three fields, and the third is the point:

| Field | Example |
|---|---|
| `name` | `"MOTIONPAY"` |
| `createdAt` | `"2026-11-09T14:02:11+07:00"` — the closest thing stored to "when did we go live with this partner" |
| `deletedAt` | `null` while active |

`deletedAt` is there on purpose, and it exposed the same omission one table
over: `GET /super-admin/base-fee` is documented as the wider configuration view
"including inactive and soft-deleted rows" while `BaseFeeDto` carried neither
`isActive` nor `deletedAt`, so it returned those rows and gave you no way to
tell them apart. **Fixed the same day — see D25.** `BaseFeeDto` now carries
both.

**Rejections:**

| Payload | Result |
|---|---|
| `[]` | 400 |
| Two entries naming the same provider | 400 naming it |
| A name outside `ProviderNameEnum` | 422 from the enum validator |

**Re-posting a provider is safe and meaningful.** `name` is the primary key, so
the upsert matches a retired row and clears its tombstone — re-posting
reactivates a partner. Re-posting a live one changes nothing except the
`updatedBy` the audit trail stamps, which is a fair record of someone having
re-activated it.

### Retiring one

`POST /super-admin/provider/retire` takes the same one-field entries:

```json
[{ "name": "TELEANJAR" }]
```

**It is refused while the provider still has an active base fee, and that
refusal is the whole value of the endpoint.** Retiring on its own is cosmetic:
it removes the provider from `GET common/div?div=PROVIDER`, which filters
`deletedAt: null` — but *nothing in the routing path reads this table*. A
merchant's provider is resolved through `merchantFee.baseFee`, filtering on the
**base fee's** `isActive` and `deletedAt`, never the provider's. So a provider
retired with live fees vanishes from every dropdown and keeps taking
transactions: the config screen says the partner is gone while money still
arrives at it.

The 422 names the fee codes that would have kept routing, so the fix is visible
from the error:

```
[0].name: still has 2 active base fees
  (MOTIONPAY_QRIS_PURCHASE, MOTIONPAY_TRANSFERBANK_DISBURSEMENT) -
  deactivate those first, or merchants keep routing to a provider no dropdown
  offers any more
```

Deactivate them with `POST /super-admin/base-fee` and `isActive: false`
(**D25**), then retire.

| Payload | Result |
|---|---|
| `[]` | 400 |
| Two entries naming the same provider | 400 |
| `INTERNAL` | 422 — the house provider, and what admins and agent-less agents resolve to |
| A provider never activated | 422 `is not configured, so there is nothing to retire` |
| A provider with an active base fee | 422 naming the codes |
| A provider **already** retired | accepted, and does nothing |

A mixed batch reports every offending entry at once, indexed as you sent them,
and writes nothing at all.

**Retiring is reversible**: `POST /super-admin/provider` on the same name clears
the tombstone. So the pair is activate / retire / reactivate, and the `GET`
shows which state each one is in.

**Close the provider's settlement windows first** *(added 2026-11-23)*. Retiring
doesn't touch `UpstreamSettlementWindow`, and `inForceWindowsByMethod` reads
windows with no provider filter, so a retired partner's window keeps driving
`FOLLOW_UPSTREAM` on its method. Once the provider is retired, the window upsert
refuses it (`assertSettlementWindowsAreUsable` → `provider '…' is not
configured`), so the window can't be closed either until the provider is
re-activated. The order that works is: close its windows, deactivate its fees,
retire.

---

### D26 — upstream settlement schedules had no write path → **fixed; new endpoints, nothing breaking**

> **Corrected 2026-11-09.** As first shipped this endpoint threw a 500 on every
> request — `effectiveFrom` never reached the service. The shape below was
> always right; the handler was not. See the 2026-11-09 update at the top.

`UpstreamSettlementWindow` is how the system knows when each partner closes a
transaction window and releases our money. `FOLLOW_UPSTREAM` eligibility cannot
answer anything without it — it is what turns "this purchase settled" into a
date a merchant can be paid on.

Until now the only rows came from a hardcoded seed (`transaction-engine.seed.ts`,
since deleted — the windows live in the dev tier now that this API exists), and
there were exactly two: MotionPay QRIS and MotionPay e-wallet. **Jatelindo and
Teleanjar had none**, so those rails had no answer at all.

| Method | Route | What it is |
|---|---|---|
| `POST` | `/super-admin/settlement-window` | Upsert an array of windows, keyed on `(providerName, paymentMethodName, label, effectiveFrom)` |
| `GET` | `/super-admin/settlement-window` | Every window, **retired ones included**, newest schedule first per rail |

Both are `SUPER_ADMIN`-only and enforced — same as D25's endpoints.

**The request:**

```json
[
  {
    "providerName": "TELEANJAR",
    "paymentMethodName": "TRANSFERBANK",
    "label": "BATCH_1",
    "windowStart": "18:00",
    "windowStartDayOffset": -1,
    "windowEnd": "12:00",
    "settlementOffset": 0,
    "settlementTime": "13:00",
    "businessDaysOnly": false,
    "effectiveFrom": "2026-01-01T00:00:00+07:00"
  }
]
```

`windowStart` / `windowEnd` / `settlementTime` are **wall-clock times**,
`"HH:MM"` in the row's own `timezone` — not timestamps, so the ISO-with-offset
convention from §4.2 does not apply to them. `settlementTime` may be `null`,
which eligibility reads as end of day.

**Two conventions worth knowing before you build a form for this:**

- **A full day is `windowEnd` equal to `windowStart`.** Both MotionPay rails are
  stored `00:00`/`00:00`. `"24:00"` is rejected on purpose — the reference
  tables in `docs/accounting/` write it that way, but allowing a second spelling
  would put rows in the table that look different and behave identically.
- **`windowStartDayOffset` is `-1` when the window opens the previous day**, as
  Teleanjar batch 1 does at 18:00 for a window closing at 12:00. It is the only
  way to express that, and getting it wrong is caught (below).

**The response** adds two derived strings so a listing row needs no formatting
logic on your side:

| Field | Example |
|---|---|
| `window` | `"18:00 (D-1) - 12:00"` |
| `releases` | `"H+1 15:00"`, or `"H+2 end of day"` when no time is published |

**Rejections**, all `422` with field keys indexed as you sent them, except the
two `400`s:

| Payload | Result |
|---|---|
| `[]` | 400 |
| Two entries with the same provider + method + label + effectiveFrom | 400 naming the key |
| Provider or payment method not configured | 422 per entry |
| `effectiveTo` not after `effectiveFrom` | 422 |
| A window longer than 24 hours | 422 on `windowStartDayOffset` — "window is 44 hours long, which is more than a day" |
| Two windows on one rail covering the same minutes | 422 on `label`, naming the other window and whether it is stored or in the same request |
| `businessDaysOnly: true` | 422 — see below |

That overlap check is the important one for a UI. `label` is part of the key, so
a mistyped label does not correct a window — it creates a second schedule
covering the same transactions, with nothing to say which wins. Teleanjar's two
batches are a legitimate pair only because their intervals do not touch. Show
the error against the `label` field.

**`businessDaysOnly` is accepted by the shape and refused by the server.** The
holiday calendar behind it is deliberately unbuilt — no partner has given us
their policy — and settlement eligibility throws rather than treating the flag
as `false`, on the grounds that failing a run is recoverable and paying early is
not. A row saved with it set would stop payouts for every merchant on that rail,
from a checkbox, with the failure surfacing somewhere else entirely. Render it
disabled, or leave it out of the form for now.

**What is still missing, and it is not code.** No schedule for **Jatelindo** is
recorded anywhere — not the seed, not
`docs/accounting/upstream-settlement-schedules.md` — and it is one of the two
live upstreams. Until someone enters one, settlement cannot answer
`FOLLOW_UPSTREAM` for that rail.

**Teleanjar's two batches went in on 2026-11-09**, through the transaction
**dev** seed rather than the API, so a development database has them and a
production one starts empty and is filled from the partner notice. They are stored
as half-open intervals — `18:00 (D-1) - 12:00` and `12:00 - 18:00` — which is
the restatement the partner has been asked to confirm, and which makes the two
windows tile the day exactly, 18 hours plus 6. Their *payment method* is the one
thing nobody has published, so `TRANSFERBANK` there is an inference, not a fact.

Nothing about any of this blocks a screen: the endpoints work, the table is just
thin.

---

### D28 — the frontend's fee-config payloads send numbers where the backend requires decimal strings → **fixed on the frontend, 2026-11-10 (`5e07d26`)**

> **Resolution, 2026-11-10.** The frontend applied the fix described at the end of this entry. Checked against `money.decorator.ts`:
>
> - All five DTOs type money/percentages as `string`.
> - The fee-config submit and both shareholder components serialize at the API boundary, with `formatFixedDecimals(x, 2)` for money and `(x, 4)` for percentages. It uses `toLocaleString` with `useGrouping: false`, so the output matches `MONEY_PATTERN`/`percentagePattern(4)`.
> - Sorters and arithmetic wrap reads in `Number()`, and percentages display at 4 decimals.
> - The mock now 422s a JSON number.
>
> Two loose ends were found at the time, and both are now closed. The fee-percentage inputs lacked `max={100}` (row 22); they cap at 100 since `b77c1af`. Agent-shareholder saves then reached the 100% total check and often failed it; that was D30, also fixed in `b77c1af`.

Found 2026-11-09, while checking what D25's `BaseFeeDto` change means for the frontend. **Pre-existing, not caused by this pull:** `UpsertMerchantFeeDto` and `UpsertMerchantAgentShareholderDto` have used `@IsMoney()` / `@IsPercentage()` since they were ported (`c978a16`, 2026-08-11). Rows 22/23 were marked ✅ on route shape alone; their payloads were never checked.

**The write side.** Both decorators are `IsString()` plus a pattern (D4: `^\d{1,13}(\.\d{1,2})?$` for money, 0–100 with up to 4 decimals for percentages). Neither `CustomValidationPipe` nor `ParseDtoArrayPipe` sets `enableImplicitConversion`, so a JSON number is not coerced to a string; it fails `IsString` as-is. The frontend sends numbers:

| Frontend call | Fields sent as `number` | Where |
|---|---|---|
| `upsertMerchantFee()` → `POST merchant/:id/provider` (row 22) | `feeInternalFixed`, `feeInternalPercentage`, `feeAgentFixed`, `feeAgentPercentage` | `src/api/config-merchant.type.ts` (`UpsertMerchantFeeDto`), filled by `Number(val)` in `config-merchant-provider/index.tsx` |
| `upsertMerchantAgentShareholder()` → `POST merchant/:id/agent-shareholder` (row 23) | `percentagePerAgent` | `config-merchant-agent/index.tsx` and `merchant/components/merchant-detail-agent.tsx`, both via `Number(agent.feeInPercentage)` |

So every save on the merchant fee-config tab and the agent-shareholder tab should come back as a 422 naming the fields. This was determined by reading both sides; it has not been reproduced against a running backend. The mock server accepts numbers, which is the likely reason it was never noticed.

**The read side has the matching drift.** `BaseFeeDto`, `MerchantFeeDto` and `AgentShareholderDto` in the frontend type every money/percentage field as `number`, but they arrive as `@ToMoneyString()` / `@ToPercentageString()` strings. Two visible consequences:

- `formatFixedDecimals(value)` starts with `Number.isFinite(value)`, which is `false` for a string, so it returns `"0.00"`. `config-merchant-provider/index.tsx` passes `feeProviderPercentage` and `feeAgentPercentage` straight in, so those columns read `0.00%` against the real backend. The provider page is unaffected because it wraps the value in `Number()` first.
- `formatFixedDecimals` defaults to 2 decimals, so even where it gets a number, a stored `0.7250` displays as `0.73%`. This is the display-side twin of the rounding D25 just removed from the backend.

**Fix (frontend only).** Type money/percentage fields as `string` on all three read DTOs and both upsert DTOs. Serialize edits as strings at the API boundary (money at 2 decimals, percentages at up to 4). Convert to `number` only for arithmetic and antd numeric props, the same pattern `f01cb07` used for balances. Display percentages at 4 decimals. Make the mock emit and validate strings so the next drift fails locally.

---

### D29 — dashboard registration hardcodes a shared password, `createAgent` sends the bank name as `bankCode`, and merchant registration was AGENT-only → **all three fixed, backend included (2026-11-30)**

> **Status, 2026-11-24.**
>
> - **Part 2** fixed 2026-11-10 (frontend `c4a0629`). `createAgent()` sends `bankCode: agentData.bankCode`, the catalogue code the bank `Select` writes into the hidden form field.
> - **Part 1** fixed 2026-11-24. `createAgent()`/`createMerchant()` send a real `password` — typed by the admin or filled by a client-side generate button, never a literal. A one-time modal after creation shows the admin the new account's email and password to copy.
> - **Part 3 (new, 2026-11-24).** Merchant registration is no longer AGENT-only: the frontend route now grants `SUPER_ADMIN`/`ADMIN` instead of `AGENT`. SUPER_ADMIN needs nothing from you (wildcard). **ADMIN needs `ROLE.ADMIN` added to `MERCHANT_REGISTRAR_ROLES`** — see rows 5 and D9.
> - *2026-11-29, checked against the code:* parts 1 and 2 work against the real backend. For part 3, `registerMerchant` already skips the shareholder row for a caller with no `config.Agent` row, so ADMIN needs nothing beyond the role list. Since the decision is that agents no longer register merchants, the list should become `[ROLE.ADMIN]` rather than `[ROLE.AGENT, ROLE.ADMIN]`; otherwise an agent can still register one through the API.
> - **Backend, 2026-11-30.** `MERCHANT_REGISTRAR_ROLES` is now `[SUPER_ADMIN, ADMIN]`, so an AGENT gets a 403. The `registrarIsAgent` branch in `registerMerchant` is gone, since no registrar can be an agent any more: a new merchant starts with no shareholder rows. The UAT harness (`apps/uat-local`) now registers merchants as the super admin.

Found 2026-11-09, while checking which registration endpoints `RolesGuard` now gates. Pre-existing, not caused by that pull.

**1. Every dashboard-created account got `"password123"` — fixed.** `createAgent()` (`src/api/agent.api.ts`) and `createMerchant()` (`src/api/merchant.api.ts`) both sent `password: "password123"` literally, ignoring any form value, and the string shipped in the production JS bundle. Decided: an admin-entered initial password with a generate button (options (a)+(b) from the original three — not (c), which would have needed new backend endpoints). Both calls now send the real submitted value, and a one-time modal shows it to the admin after creation, with a warning it won't be shown again. Still subject to the backend's `@MinLength(8)` on both DTOs — no DTO change.

**2. `createAgent` sent the display name as `bankCode` — fixed.** The create-agent form stores the bank's display name in `bankName` and the real code in a hidden `bankCode` field (`manage-agent/index.tsx`); it now sends `bankCode: agentData.bankCode`, matching `createMerchant()`.

**3. Merchant registration was AGENT-only; ADMIN and SUPER_ADMIN now register merchants too.** Decision: agents no longer register merchants — ADMIN and SUPER_ADMIN do it directly from the dashboard's Create Merchant screen, replacing the "sign in as the shared AgentInternal account" workaround `named-principals.md` describes. See the new block at the top of this doc, D9's updated prose, and row 5 for the one thing this needs from you (`MERCHANT_REGISTRAR_ROLES` + `ADMIN`). This also settles the question `named-principals.md` §7 raised and left open ("decide whether SUPER_ADMIN belongs in `MERCHANT_REGISTRAR_ROLES` before turning it on") — yes, and ADMIN too.

---

### D30 — agent-shareholder saves fail the backend's "exactly 100%" rule → **fixed on the frontend, 2026-11-10 (`b77c1af`)**

> **Resolution, checked 2026-11-11.** Both components implement steps 1–5 below:
>
> - `selectedAgents` maps every row with `N` → `U`.
> - `splitEvenly()` produces 4-decimal shares with the exact remainder on the last row.
> - `updateFee` stores 4 decimals.
> - The pre-submit check is `totalTenThousandths !== 1_000_000` over the non-`D` rows.
> - The mock returns the backend's 400 shape for a wrong total.
>
> The rewrite of the add/delete handlers introduced, or kept, a separate defect: earlier `D` rows are dropped or resurrected. That is tracked as **D31**.

Found 2026-11-10, while checking the D28 fix. **Pre-existing:** it was hidden behind D28, because every shareholder save failed validation before reaching this check. The mock never checks the total, which is why the frontend's live test after `5e07d26` passed.

**The backend rule.** `ConfigMerchantService.assertShareholderPercentagesTotal()` sums `percentagePerAgent` over the **submitted** entries whose `action` is not `D`, using `Decimal`. Unless that sum equals exactly `100`, it throws a 400 `Sum of agent shareholder percentage must be 100%`, with `fields.percentagePerAgent = "Current sum is …%"`. It checks the batch, not the resulting table. Its comment says the frontend "has to post the merchant's complete shareholder set, which is what it does", and that assumption is wrong.

**What the frontend does.** Both `config-merchant-agent/index.tsx` and `merchant/components/merchant-detail-agent.tsx` have identical logic:

| Step | Behavior | Effect against the backend |
|---|---|---|
| Building the payload (`selectedAgents`) | Filters out rows with `action === N` | A manual edit that leaves any shareholder unchanged sends a partial set. Example: A 50 / B 25 / C 25, change B → 30 and C → 20. Only B and C are sent, the sum is 50, and the backend returns 400 although the resulting table totals 100 |
| Adding or removing an agent | Re-splits every row to `formatFixedDecimals(100 / n)`, which is **2 decimals**, and marks them all `U` | The full set is sent, but n = 3, 7 or 9 gives 99.99, 100.03 or 99.99 → 400, or the frontend's own "exceeds 100" error |
| Manual edit (`updateFee`) | Stores `formatFixedDecimals(numericFee)`, which is **2 decimals** | A 4-decimal split (`33.3333`/`33.3333`/`33.3334`) cannot be entered. D28 fixed the 4-decimal *display* but not this *input* |
| Pre-submit check | `roundToDecimals(sum, 2) > 100` | Under 100 passes locally and fails on the server. The 2-decimal rounding also hides near-misses such as 99.999 |

**Fix (frontend only; both components):**

1. Send every non-deleted shareholder, mapping unchanged rows from `N` to `U`; `U` is an upsert on the backend, so resending is harmless. Keep the `D` rows.
2. Store shares at 4 decimals in the add, delete and edit handlers.
3. When auto-splitting, give the last row the exact remainder, e.g. `33.3333` / `33.3333` / `33.3334`. The mock's `randomShareholders()` already does this.
4. Before submitting, require the non-`D` total to be exactly `100.0000`, compared at 4 decimals (or in integer ten-thousandths). Show the current sum when it isn't.
5. Make the mock's `POST merchant/:id/agent-shareholder` apply the same total check, so the next drift fails locally.

**Backend alternative, not recommended.** The backend could validate the resulting table instead of the batch. That would also accept partial batches, but it means reading the current rows inside the transaction and changing a documented contract. Steps 1–4 on the frontend are smaller and keep the contract as written.

---

### D31 — the agent-shareholder delete/add handlers lose or resurrect deleted rows → **fixed on the frontend, 2026-11-11 (`bd0c56f`)**

> **Resolution, 2026-11-11, same day as the finding (`bd0c56f`).** Both components implement the fix below:
>
> - `handleDeleteAgent` splits `agentsDataSource` into `live` and `deleted`, resplits `live without id` as `U`, and carries the other `deleted` rows through untouched — adding the newly-deleted row (as `D` at `0.0000`) only if it was previously persisted.
> - `handleAddAgent` removes the target id from `deleted` if re-adding it on purpose, then resplits `[...live as U, id as I]`, leaving every other `deleted` row alone.
> - The delete button on the last live row is now disabled, since deleting it would make the total 0, which both sides refuse.
>
> Verified against the mock: deleting two persisted shareholders in one session now leaves exactly one survivor at 100%, holding through save and a full page reload. Adding a different new agent after a delete no longer resurrects the deleted one; a deliberate re-add brings it back correctly, split evenly.
>
> Re-checked against the backend: a re-add goes out as `I`, which `upsertAgentShareholder()` upserts exactly like `U`. A `D` is only emitted for a row in the loaded snapshot, and the post-save refetch resets that snapshot, so the strict `delete` never sees a row that is already gone.

Found 2026-11-11, while checking the D30 fix (`b77c1af`). It is in both `config-merchant-agent/index.tsx` and `merchant/components/merchant-detail-agent.tsx`, which share the same code. The table only displays non-`D` rows, so neither symptom is visible before saving.

**1. A second delete drops the first one (data integrity).** `handleDeleteAgent(id)` builds the new state as `splitEvenly(rows that are not id and not D)` plus, if `id` was persisted, `id` marked `D`. Any row deleted **earlier** in the session is excluded by the "not D" filter and never added back.

| Step | Local state | Submitted batch |
|---|---|---|
| Loaded | A 50, B 25, C 25 (all persisted) | — |
| Delete C | A 50 U, B 50 U, C D | — |
| Delete B | A 100 U, B D (**C's `D` row is gone**) | `A U 100, B D` |
| After save | Backend checks the batch: 100 ✓. It deletes B and upserts A = 100. C is untouched | **Stored: A 100 + C 25 = 125%** |

As D30 records, `assertShareholderPercentagesTotal()` checks the batch, not the resulting table, so nothing on the server catches this. The mock applies the batch to its stored state, so the bug reproduces locally: after saving, refetch and see C again.

**2. Adding an agent after a delete resurrects the deleted one.** The add handler maps **every** row to `U` before calling `splitEvenly()`, including rows marked `D`.

- For A 60 / B 40: delete B, then add C. The new state is A, B and C all live at `33.3333 / 33.3333 / 33.3334`, so B is back on screen with a share.
- Re-adding a persisted agent takes a different path, which also maps the other `D` rows to `U`.
- If the earlier `D` row was already lost to (1), re-adding that agent does nothing, because it isn't in the array to flip back to `I`.

**Fix (frontend only; both components).** Treat `D` rows as a separate list that the handlers carry through untouched:

1. Split `agentsDataSource` into `live` (not `D`) and `deleted` (`D`).
2. **Delete `id`:**
   - Compute `next = splitEvenly(live without id, as U)`.
   - Keep the other `deleted` rows.
   - If `id` was persisted, add it as `D` at `0.0000`. A never-persisted row is simply dropped.
3. **Add `id`:**
   - Remove `id` from `deleted` if it is there.
   - Compute `next = splitEvenly([...live as U, id as I])`.
   - Keep the remaining `deleted` rows. An upsert makes `I` on a previously persisted agent safe.
4. **Verify against the mock:**
   - Delete two persisted shareholders, save, and refetch. Both should be gone and the remaining total should be 100.
   - Delete one, add another, and confirm the deleted one does not reappear.

**Related backend question, no action implied.** A merchant can legitimately have **no** shareholders: one registered by SUPER_ADMIN has none, and `GET merchant/:id/config` returns `agentShareholders: null`. But an all-`D` batch sums to 0 and is refused, so once a merchant has shareholders they can never be cleared to none through the API. If "no shareholders" should be reachable again, the rule needs an exception for an empty surviving set, and the frontend would then drop its guard. If it should not, nothing more is needed: since `bd0c56f` the frontend disables the delete button on the last live shareholder (tooltip "A merchant must keep at least one shareholder"), so it never sends an all-`D` batch. **Still unanswered.**

**Update 2026-11-24 (D29 part 3):** the no-shareholder case above stops being a SUPER_ADMIN-only corner case. ADMIN now registers merchants too, through the exact same `registrarIsAgent` path, so every merchant an ADMIN registers has no shareholder from day one, same as a SUPER_ADMIN-registered one always did. Makes this question more worth answering, doesn't change the answer either way.

---

### D32 — `MerchantSettlementPolicy` had no controller → **fixed; new endpoints, your policy page can leave its mock**

The last thing **D24** left open. D24 replaced `Merchant.settlementInterval`
with `settlement.MerchantSettlementPolicy` and four modes, and its own ownership
table said the new table is edited "**admin, through this dashboard**". Nothing
was ever built for it.

What existed before this change:

| | |
|---|---|
| `user.service.ts` — `registerMerchant` | the **only** write in the repo: the default `FOLLOW_UPSTREAM` row on `'*'` |
| `apps/settlement` enqueuer and runner | reads |
| `AUDITED_MODELS` | the model was already listed, ready for writes that did not exist |

So a merchant's settlement terms were fixed at registration and could not be
changed through the API at all. `INSTANT`, `FIXED_DELAY` and `SCHEDULED` were
unreachable in production however the contract was written — you could not sell
a merchant T+2, because there was nowhere to record it.

The route that *looked* like the read is a husk. `GET
merchant/:merchantId/interval` (row 20) still carries the summary "Merchant
settlement interval", but since the Step 15 cleanup dropped the column its
service only checks the merchant exists and returns `MerchantIntervalDto`, which
has exactly one field: `userId`. **Nothing for you to change** — you already
stopped calling it — but do not read its name as a feature. *(Removed
2026-12-03, B30.)*

#### Where it went, and why not super-admin

`POST` / `GET /merchant/:merchantId/settlement-policy`, in
`ConfigMerchantController` beside the fee and shareholder writes.

A settlement policy is per-merchant commercial configuration, negotiated per
merchant, the same kind of thing as `MerchantFee` — and an ADMIN owns it, not
only a SUPER_ADMIN. Upstream settlement **windows** stay under `/super-admin`
(rows 61–62) because those are partner-wide and describe when *someone else*
pays *us*. Two different tables, two different owners.

#### The one behaviour to build the UI around: a change is two rows

A batch that ran last month ran under last month's terms, so editing a policy in
place destroys the only answer to "why was this merchant paid T+1 in September
when their contract says T+2?". The server therefore treats `effectiveFrom` as
part of the key:

- **A new `effectiveFrom`** closes the row in force before it — setting its
  `effectiveTo` to the new row's start — and inserts the new one, in one
  transaction. Two rows, one of them historical.
- **The same `effectiveFrom`** corrects that row in place. This is what a typo
  needs, and it works on a *historical* row too: correcting September's terms is
  allowed even though October's exist, and it does **not** re-open September.

The server does the closing rather than asking you to send both rows, because
the invariant is "at most one row in force per `(merchant, method)`" and a caller
who has to restate the old row's exact key to maintain it will eventually get it
wrong.

**`effectiveTo` has three meanings, so send it deliberately:**

| You send | What happens |
|---|---|
| omitted | a stored end date is left alone — use this when correcting a superseded row |
| `null` | the terms are current, with no end date |
| an ISO date | a term known to end on that date |

Omitting it on a superseded row and having the server write `null` would re-open
it and leave two rows in force. That is why it is omit-means-leave rather than
omit-means-null.

#### One caveat on "the same `effectiveFrom`", for merchants registered before 2026-11-14

**Send back the exact `effectiveFrom` string the GET gave you** — that is all
the UI has to do, and from now on it works. There is one set of rows where it
will not, and it is worth knowing why before you see it in the wild.

Dates leave this API at **second precision** — `2026-11-14T23:28:56+07:00`, no
milliseconds, the same shape as every other date here. Until 2026-11-14 the
default policy row created at registration was written straight off the clock,
*with* milliseconds. So the value you were served was never quite the value
stored, your correction missed the key by a fraction of a second, and the server
did the only thing it could: treated it as a new term, closed the original and
inserted a second row.

| Row | Correcting it in place |
|---|---|
| any policy **you** wrote through this endpoint | works |
| a registration default from **2026-11-14 onward** | works |
| a registration default from **before that** | silently supersedes instead |

What you would see in the third case: you edit a merchant's starting terms, the
call succeeds, and the GET comes back with **two** rows for `'*'` instead of one
— the original closed with an `effectiveTo` a fraction of a second after its
start, and your edit as a new term beside it.

**Nothing for you to build around it.** The resolution rule is unchanged, the
newest row still wins, and the merchant settles on the terms you entered. It is
untidy history, not wrong behaviour. If a listing shows a `'*'` row whose
`effectiveFrom` and `effectiveTo` are in the same second, that is what it is.

The fix is `DateHelper.nowAtApiPrecision()` in `registerMerchant`
(`bcb6f06`) — the clock truncated to the second, so what is stored is exactly
what you are served. Rows written before it keep their milliseconds; nothing
backfills them.

#### The rejection list

All 422 with per-field keys, `[index].field`, the same shape as rows 56 and 61:

| Field | Refused when |
|---|---|
| `paymentMethodName` | not `'*'` and not a configured `PaymentMethod`; also a shape failure if it is not `'*'` or upper-case |
| `delayDays` | absent on `FIXED_DELAY`; outside 0–31 |
| `releaseTimes` | not exactly one entry on `FIXED_DELAY`; empty on `SCHEDULED`; duplicates; any entry not zero-padded `HH:MM` (`"7:00"` and `"24:00"` are both refused) |
| `businessDaysOnly` | `true` — `BusinessDayCalendar` is unbuilt and settlement eligibility throws rather than guessing a holiday policy. **Do not offer the checkbox** |
| `effectiveFrom` | a later schedule for that method already starts at or after it, and the key is new. Retire that one first, or pick a later date |
| `effectiveTo` | at or before `effectiveFrom` |

Plus 400 for an empty array or two entries sharing `(paymentMethodName,
effectiveFrom)`, and **404** for an unknown `:merchantId` — on both verbs. The
GET 404s rather than returning an empty list, so "this merchant has no policies"
and "this merchant does not exist" are distinguishable.

#### What the GET gives you

`MerchantSettlementPolicyDto[]`, superseded and retired rows included, newest
terms first per method. It carries a derived **`releases`** string so a listing
row needs no mode-switching logic:

| Mode | `releases` |
|---|---|
| `INSTANT` | `within about 10 minutes of capture` (since 2026-12-03; `immediately on capture` before, which overstated a ten-minute slot) |
| `FOLLOW_UPSTREAM` | `when the upstream settles` |
| `FIXED_DELAY` | `T+2 at 10:00` |
| `SCHEDULED` | `daily at 06:00, 12:00, 23:00` |

Built from the mode rather than from whichever columns happen to be set, so a
leftover `delayDays` on a `SCHEDULED` row cannot leak into the description of a
rule that ignores it. Times are sorted for display.

Two things to know when rendering the list:

1. **`'*'` sorts before a real method name** — `*` is ASCII 42 — which is the
   *opposite* of resolution order, where an exact method match beats the
   default. The listing is history, not precedence. If you want to show "the
   rule that applies", pick the override first; D24's "How a policy is chosen"
   section has the query.
2. **Dates are `+07:00` ISO strings**, like every other date in this API.

#### Enforcement, and the hole next door

These two routes carry `@Roles(SUPER_ADMIN, ADMIN)` — the new
`MERCHANT_TERMS_ROLES` constant — and they are the only routes in
`ConfigMerchantController` with an enforced role. The rest, rows 20 and 21 plus
the fee and shareholder POSTs, have `@CheckPolicies()` alone, which enforces
nothing (**D3**), so they are reachable by any authenticated role today.

That is a pre-existing gap tracked under D3, not something this change
introduced, and it was not a reason to ship a new route open: a MERCHANT who
could set its own policy to `INSTANT` would be writing itself a credit line
against money we have not received yet. AGENT is excluded for the matching
reason — an agent should not set the fees it earns a share of.

**Nothing for you to change here**, but if your policy page is reachable by a
non-admin role it will now get a 403 where the fee page does not.

#### Verified

Measured against a throwaway Postgres with the auth, config and transaction
migrations applied, payloads pushed through the same `ParseDtoArrayPipe` the
controller uses and into the real service with the audit extension attached: 40
checks, all passing. That run found two defects before the endpoint shipped —
correcting a historical row was refused whenever a later schedule existed, and
correcting a superseded row re-opened it and left two rows in force. Both are
invisible to types and lint and obvious the first time a real payload goes
through, which is the same lesson as the `b4e10c4` settlement-window 500.

A third defect survived that run and only surfaced the next day, when the local
injection chain ran against a live stack: the millisecond mismatch above. It was
invisible to the throwaway-Postgres run because that run posted dates it had
constructed itself, never dates the API had served back. Re-measured end to end
afterwards — a freshly registered merchant stores `16:28:56.000`, the GET serves
`2026-11-14T23:28:56+07:00`, and posting that string back with different terms
updates the same row id and leaves the merchant with exactly one policy row.

---

### D33 — the frontend's settlement-policy tab doesn't match D32's contract → **fixed on the frontend, 2026-11-16**

> **Resolution, 2026-11-16, same day as the finding (`1a2bf47`).** The frontend implements steps 1–7 below:
>
> - The POST sends an array of `UpsertMerchantSettlementPolicyDto`, always including `businessDaysOnly: false`.
> - A new "Effective From" field defaults to now and is sent at whole-second precision with an offset (`dayjs(v).startOf("second").format()`).
> - A "Correct" action on every row (current, upcoming, history) disables `paymentMethodName` and `effectiveFrom` and resends `effectiveFrom` exactly as the GET returned it; the end-date field starts blank so an untouched save omits the key rather than risking a `null`.
> - `MerchantSettlementPolicyDto` gained `releases`/`deletedAt`; the listing splits Current/Upcoming/History.
> - The whole tab, not just its write actions, is hidden for any role but `adminSuper`.
> - The mock was brought to the same contract, including the batch-wide business-rule 422s, the first-entry DTO-shape 422s, the "later schedule" refusal, and the empty-array/duplicate-key 400s.
>
> Verified against the mock, with state persisting correctly across page reloads: adding `FIXED_DELAY` T+2 for `'*'` correctly superseded the prior active row, closing it in history at exactly the new row's `effectiveFrom`; correcting the new row's `delayDays` kept the identical `effectiveFrom` and stayed the sole active row; the superseded rows stayed closed throughout; submitting `FIXED_DELAY` with no `delayDays` left the save blocked. Not done, left as a disclosed gap: mapping business-rule field errors onto the specific form field (the existing global toast already joins them into one line). The two backend questions below remain open.

Found 2026-11-16, comparing D32 against the frontend's `config-merchant-settlement` tab. That tab was built ahead of the backend against the frontend's own stateful mock, and its comments still describe the pre-D32 design ("a policy is never edited in place"). **Already right:**

- the URLs (`merchant/:id/settlement-policy`, with the same merchant id the fee and shareholder tabs use);
- the GET envelope (`ResponseDto<MerchantSettlementPolicyDto[]>`) and its existing fields;
- `'*'` for the default, and the four modes with their mode-dependent fields;
- `businessDaysOnly` never offered.

The gaps, all in `src/api/merchant-settlement-policy.api.ts`, `.type.ts`, the tab component and `fake/`:

| Frontend today | Backend (D32) | What happens against the real API |
|---|---|---|
| The POST body is **one object** | An array (`ParseDtoArrayPipe`) | 422 `Request validation failed` with an **empty** `fields` map. Nest's `ParseArrayPipe` passes its "parsable array expected" string to `validationExceptionFactory`, which finds no field errors in it, so the toast does not say what is wrong |
| No `businessDaysOnly` | Required boolean | 422 on `businessDaysOnly`, once the body is an array |
| No `effectiveFrom`; the mock stamps "now" itself | A required ISO date, and part of the key | 422 on `effectiveFrom` |
| POST typed as returning the created row | `data: null`, `status: CREATED` | Type only. The page refetches after saving anyway |
| `MerchantSettlementPolicyDto` lacks `releases` and `deletedAt` | Both are served | Type only today. `pickActivePerMethod()` never checks `deletedAt`, so a retired row with no end date would be picked as current |
| No way to correct a row | The same `effectiveFrom` corrects that row in place | Every typo fix becomes a new term in the history |
| The tab is shown to everyone who can open `/config/merchant` (`SUPER_ADMIN`, `MERCHANT`), with the form disabled for non-admins | `@Roles(SUPER_ADMIN, ADMIN)` on **both** verbs | A MERCHANT opening the tab now gets a 403 toast instead of a read-only view |

**Fix (frontend only):**

1. **The request.** Post an array of `UpsertMerchantSettlementPolicyDto`:
   - `paymentMethodName` is `'*'` or the method name;
   - `mode`, plus `delayDays`/`releaseTimes` as the mode needs;
   - `businessDaysOnly: false`;
   - `effectiveFrom`;
   - `effectiveTo` only when the admin sets an end date.

   The POST's return type becomes `ResponseDto<null>`.
2. **An effective-from field.** It defaults to now.
   - Send it at **whole seconds with an offset**: `dayjs(v).startOf("second").format()` gives `2026-11-16T10:00:00+07:00`. `ToJsDate` keeps whatever precision arrives, so a millisecond sent by the client becomes part of a key the API can never serve back (see `bcb6f06`'s note in `DateHelper.nowAtApiPrecision`).
   - A future date schedules the change. The server closes the current row at that moment.
   - A date at or before an already-stored later schedule for the same method is refused with a 422 on `[0].effectiveFrom`.
3. **A "correct" action on each row.**
   - Prefill the form.
   - Keep `effectiveFrom` read-only, and send it **exactly as the GET returned it**.
   - **Omit** `effectiveTo`, so a superseded row keeps the end date it was given. Sending `null` would re-open it.
   - For merchants registered before 2026-11-14, correcting the registration default still supersedes instead (D32's caveat). That is expected; it shows up as a same-second row in the history.
4. **Types and the listing.**
   - Add `releases` and `deletedAt`.
   - Pick the current row from rows with `deletedAt === null`.
   - Show a future-dated row as upcoming rather than as history.
   - `releases` is English-only, so keep the localized `describeTerms()` for display if the Indonesian locale matters.
5. **Mirror the cheap checks** before submitting:
   - `delayDays` 0–31;
   - exactly one release time for `FIXED_DELAY` (already done);
   - at least one and at most 48 release times for `SCHEDULED`, with no duplicates;
   - `effectiveTo` after `effectiveFrom`.

   Everything else comes back as a 422 keyed `[0].field`. The ky hook already joins these into its toast; mapping them onto the form fields is better.
6. **Gate the tab to admins** (`AccessControlRoles.adminSuper`), at least until the first question below is answered.
7. **Bring the mock to the same contract:**
   - array body and required fields;
   - supersede on a new `effectiveFrom`, correct on an existing one;
   - the "later schedule" 422, and the validations above;
   - `data: null`;
   - rows with `releases` and `deletedAt`, dated as `+07:00` whole-second strings, so step 3's round trip is exercised locally.

**Verify** against the mock and, if possible, the backend dev stack:

- Add `FIXED_DELAY` T+2 at 10:00 effective now. The GET should show two `'*'` rows, with the old one closed at the new one's start.
- Correct that new row's `delayDays`. It should keep the same `id` and still be the only row in force.
- Correct the superseded row. It should stay closed.
- Save `FIXED_DELAY` without days. That should be a 422 on the field.
- Log in as a merchant. There should be no settlement tab and no 403.

**Questions for the backend, no action implied:**

- **Should a merchant read its own settlement terms?** The tab was designed to show them read-only, and the GET now refuses MERCHANT. If merchants should see them, that needs a merchant-scoped read; the write stays admin-only either way.
- **How is a policy row removed?**
  - `resolveSupersededPolicies()` answers a new `effectiveFrom` that falls behind a later schedule with "retire it first".
  - But no route retires a policy row, and the upsert clears `deletedAt`.
  - So a future-dated row entered by mistake can only have its terms corrected, never moved or removed. Until it takes effect, it also blocks every earlier change on that method.

**Related, frontend-side, no action yet:**

- **No `ADMIN` role on the frontend.** `MERCHANT_TERMS_ROLES` admits ADMIN, but no frontend route lists an `ADMIN` role, so an ADMIN account sees no menus. This matters once `POST super-admin/register-admin` (row 54) is used to create operators. *(Closed 2026-11-19, `ea57c4e`: ADMIN is a frontend role with SUPER_ADMIN's access outside `super-admin/*`. On 2026-11-20 it was checked against `RolesGuard`, and no route the frontend opens to ADMIN returns 403.)*
- **The registering agent's 0% row and the auto-split.** Every merchant an agent registers carries that agent as a 0% shareholder (`registerMerchant`, confirmed by `2af49cb`). When another agent is added, the shareholder tab's `splitEvenly()` gives that row an even share. Whether the registrar should stay at 0 by default is a product call; today the admin edits it back by hand. *(2026-11-19: until `36e7fb3` this row also rolled back every captured payment for those merchants. That is fixed in the transaction service: a zero share gets no balance leg, and its fee-detail row stays at 0.00. The product question remains.)*

---

### D34 — settlement doesn't honour a method's own policy under a non-`FOLLOW_UPSTREAM` `'*'` policy, and the policy tab offers methods settlement never claims → **backend fix built 2026-12-03, on `dev` (`636a870`) and held for review before it reaches `main` (B14); the frontend fixes are done (`d35773d`, 2026-11-19)**

> **2026-12-03 (B14):** a `'*'` run now skips the methods its merchant has a policy of their own for, in force at the run, so a method's own policy always wins. It is the first fix option below. It is on `dev` as `636a870`, and must be reviewed before `dev` is merged to `main`; see the 2026-12-03 (fourth change) block. **Frontend:** keep the overtake warning until this reaches `main`, then remove it.

Found 2026-11-19, from build-order finding 10b (`9ea132f`), and confirmed in `apps/settlement`. The dashboard API is unchanged. What changes is what a policy row *means*.

**How settlement picks terms today:**

- `EnqueuerService.runsFor` fans a `'*'` policy out into one run per method **only** when its mode is `FOLLOW_UPSTREAM`. A `'*'` policy in `INSTANT`, `FIXED_DELAY` or `SCHEDULED` produces one run with `paymentMethodName = '*'`.
- That run's claim in `SettlementService` is `(${run.paymentMethodName} = '*' OR p."paymentMethodName" = ${run.paymentMethodName})`. For `'*'` that is always `TRUE`, so it claims purchases in **every** method.
- `resolveCutoff` orders most specific first, but for a `'*'` run it can only find the `'*'` policy. So those purchases settle on the `'*'` terms.
- A method's own policy still enqueues its own runs. Whichever run claims a purchase first wins.

| Policies | Outcome |
|---|---|
| `'*'` `FOLLOW_UPSTREAM` + a `QRIS` row of any mode | Correct. The QRIS fan-out run resolves the QRIS policy |
| `'*'` `INSTANT` + `QRIS` `FIXED_DELAY` T+2 | **QRIS is paid within ten minutes**, by the `'*'` run |
| `'*'` `FIXED_DELAY` + `QRIS` `SCHEDULED` | Correct only by ordering: the QRIS runs release sooner and claim first |

It is latent: the only UAT merchant with both shapes (merchant 28) has no purchases. But the frontend tab lets an admin build the bad shape in two saves, and shows the method row as if it wins.

**Settlement only claims purchases.**

- `PurchaseTransaction` is the only table it claims from. So a policy or a window on a method outside the `{PURCHASE}` methods in `config.PaymentMethod` (`QRIS`, `VIRTUALACCOUNT`, `DIRECTEWALLET`) is never used.
- The policy POST accepts any configured method: `loadPaymentMethodNames` checks existence only.
- The frontend tab's dropdown reads `common/div?div=PAYMENT_METHOD`, which lists payout rails too, and the frontend mock seeds two `TRANSFERBANK` policy rows.

**`INSTANT` is a ten-minute slot**, not "the moment the payment succeeds" as the frontend's hint says. The code has `INSTANT_SLOT_MINUTES = 10` in `policy.due-at.ts` and the enqueuer on `EVERY_10_MINUTES` (see `settlement-policy-explained.md`, "`INSTANT` — the honest answer is that it does not fit").

**Fix — frontend (small, no backend dependency) — ✅ done 2026-11-19 (`d35773d`), checked 2026-11-20.** All four items below landed:
- `detectOvertakeRisk()` drives the tab banner, and the modal warning is checked against a draft row.
- The dropdown reads `PAYMENT_METHOD_PURCHASE`.
- `modeINSTANTHint` says "within about ten minutes" in both locales.
- In the mock:
  - it uses the real names;
  - its two `TRANSFERBANK` policy rows moved to `VIRTUALACCOUNT`;
  - a second demo merchant seeds `'*'` `INSTANT` + `QRIS` `FIXED_DELAY`.

  The name fix also repaired the mock's `createDisbursementDestination`, whose `"TRANSFERBANK"` check had never matched.

1. **A warning** on the tab, and in the modal before saving. Show it when a current or upcoming `'*'` row in a mode other than `FOLLOW_UPSTREAM` coexists with a current or upcoming method row. Remove it once the backend fix lands.
2. **Purchase-only dropdown:** read the method list from `common/div?div=PAYMENT_METHOD_PURCHASE`, and keep `'*'`.
3. **The `INSTANT` hint:** reword it to "within about ten minutes".
4. **The mock:**
   - `PAYMENT_METHODS` in `shared.ts` uses the `explain` column as `name` (`VIRTUAL_ACCOUNT` for `VIRTUALACCOUNT`, `TRANSFER_BANK` for `TRANSFERBANK`, and so on). Switch it to the real names.
   - Move the seeded `TRANSFERBANK` policy rows to a purchase method.
   - No `src/` code compares method names, so the real API is unaffected.

**Fix — backend (your call):**

- Make a `'*'` run skip methods that have their own policy in force, or fan every `'*'` mode out per method as `FOLLOW_UPSTREAM` already is. **Built 2026-12-03 (B14), the first option, on `dev` (`636a870`) and held for review before it reaches `main`.**
- Restrict the fan-out to purchase methods. This is 10b's narrow fix, and it also silences the `TRANSFERBANK` error on every tick. ✅ **Done 2026-12-03 (B26):** `runsFor()` fans a `'*'` `FOLLOW_UPSTREAM` policy out over `PURCHASE_PAYMENT_METHOD_NAMES` only. The first item, the wildcard claim itself, is still open (B14).
- **Question:** should `POST merchant/:merchantId/settlement-policy` refuse a non-purchase `paymentMethodName`? The base-fee POST already checks transaction types.

**Related, no action (10a):** a new policy skips any boundary before its `effectiveFrom`. So a `FOLLOW_UPSTREAM` merchant can sit at a large PENDING with no AVAILABLE until the provider's next settlement time. That is correct, and worth a line in the tab's hint. ✅ **Done on the frontend:** `merchant.modeFOLLOW_UPSTREAMHint` says a large Pending balance with nothing yet Available right after switching to this mode is expected, not an error, in both languages. (This was never the frontend's Optional A, which was the raw payment-method `explain`, now its T7.)

---

### D35 — the Super Admin screens can't bring a partner live in production → **settled: all six items fixed on the frontend (checked 2026-12-03)**

> **Settled 2026-12-03** (frontend `c570928`, checked against the code): items 5 and 6 were fixed in `dbc21b7` (SBI and NOBU can be activated, with a "not integrated yet" caution) and `5bba869` (the overlap banner drops a pair once its overlap has ended). Both optional backend ideas at the end are built too (B24, B25). The frontend can now read the provider list from `GET super-admin/provider-names` instead of its hand copy (its tracker's To do #4).

> **Status 2026-11-29** (frontend `cdb3dcb`, checked against the code):
> - items 1 and 2 are fixed (`1b0b039`, `4b60f52`);
> - item 3 is fixed: its pre-save warning compares effective periods since `f91ce2c`;
> - item 4 is fixed (`72b523f`);
> - items 5 and 6 are new this pass: the provider list lacks `SBI`/`NOBU`, and the overlap banner counts overlaps that have already ended.
>
> A partner can be brought live in production from the UI alone.
>
> **2026-12-03:** both optional backend ideas at the end of this section are built. `GET super-admin/provider-names` (B24) lists the enum, so item 5's copy can go, and retire is refused while a window is in force or upcoming (B25), which covers item 4's ordering.

Found 2026-11-20, comparing frontend `e8fc4da` with `apps/dashboard/src/super-admin` at `9ea132f`.
- Every call the five screens make matches its DTO and service.
- Reset Password (row 55) and Register Admin (row 54) are complete.
- The gap is in what a production database starts with. The mock never reproduces it, because `PROVIDER_STORE` and the base-fee list mirror the dev seed.

**What production starts with:**

- `config.Provider` holds `INTERNAL` only (migration `20261105200000`). `DEV_PROVIDERS` in `config-dev.seed.ts` is development-only, by design (D27).
- `config.BaseFee` is empty: there is deliberately no migration (D25).
- `UpstreamSettlementWindow` is empty (`5c7ffad`).

**1. Providers (row 58).**
- The screen lists `GET super-admin/provider` and offers Activate only where `deletedAt !== null`. A partner that was never configured has no row, so no control ever sends its name.
- Until a partner is activated:
  - every provider dropdown (`common/div?div=PROVIDER`) is empty;
  - the base-fee and window POSTs answer 422 `provider '…' is not configured`.
- Fix: an "Activate provider" control that offers the `ProviderNameEnum` names not already listed (`MOTIONPAY`, `TELEANJAR` and `JATELINDO` today). No endpoint lists the enum, so the frontend keeps a copy.
- ✅ **Fixed in `1b0b039`:** Activate New Provider, offering `ACTIVATABLE_PROVIDER_NAMES` (the enum minus `INTERNAL`) less the names the GET returns, behind a confirm.

**2. Base fees (row 56).**
- The screen edits returned rows only. Production has none, so nothing can be configured, including `INTERNAL`'s `TRANSFERBANK` + `TOPUP` fee, which top-ups use.
- Fix: an "Add base fee" form with these fields:
  - **provider:** from `GET super-admin/provider`, active rows. This offers `INTERNAL`, which `common/div?div=PROVIDER` leaves out;
  - **transaction type**;
  - **method:** from `common/div?div=PAYMENT_METHOD_<type>`;
  - **`isActive`**;
  - **money and percentage**, as decimal strings.

  It should catch an existing triple on the client, because the POST upserts.
- Also: `upsertBaseFee()`'s update writes `deletedAt: null`, so saving any edit to a soft-deleted row restores it. The screen should say so before saving.
- ✅ **Fixed in `4b60f52`:** the form is built exactly as above.
  - It warns live when the triple already exists, and says when that row is soft-deleted.
  - Saving an edited deleted row from the table asks first, naming how many rows will be restored.
- Two small frontend follow-ups, not blocking:
  - a retired provider's rows are listed but every write for them is refused, so the screen should lock them;
  - a successful Add refetches and drops any unsaved table edits.

**3. Settlement windows (row 61), small:**

- the label `Input` upper-cases with CSS `textTransform`, not its value, so `daily` displays as `DAILY` and fails `WINDOW_LABEL_PATTERN`. ✅ **Fixed in `4b60f52`** (a form `normalize`);
- Correct omits `timezone`, and the update writes `timezone ?? SETTLEMENT_TIMEZONE`. This is latent, because every row is `Asia/Jakarta`. ✅ **Fixed in `4b60f52`**: Correct and Replace's new entry resend the target row's own `timezone`;
- the multi-window warning appears only after saving, while row 61 asks for one before. ⚠️ **Half done in `4b60f52`.**
  - The modal now warns live, but only when the draft and another window on the method are both in force today.
  - `inForceWindowsByMethod(now)` runs on every tick, so a future-dated draft beside an open-ended window on the same method still saves unwarned. That is how a partner switch on a date is entered, and the method stops settling from its start date if the old window isn't closed too.
  - The table banner has the same blind spot.
  - Fix: compare effective periods, not "in force now". Replace stays clear, because its closing entry ends the old row at the new row's `effectiveFrom`.
  - ✅ **Fixed in `f91ce2c`:** `effectivePeriodsOverlap()` is your half-open test, applied to the draft and to every pair in the banner, naming the date a future conflict starts. See item 6 for the one gap it left;
- closing a purchase method's only in-force window stops `FOLLOW_UPSTREAM` settlement on it without any error, and the Close confirm doesn't say so. ✅ **Fixed in `4b60f52`**: the confirm adds a line exactly when the row is that method's only in-force window. Since `f91ce2c` it names an upcoming window's start date when one exists.
  - `runsFor` fans `'*'` out only over methods that have a window.
  - `mostRecentDueAt` returns null when there is no window.

**4. Retiring a provider and its windows (row 59), small — added 2026-11-23, from `fcb2605`.**
- The retire confirm now says retiring doesn't close the partner's windows, which is true. But it says to close them "separately on Settlement Windows", which only works *before* retiring.
- After a retire, `assertSettlementWindowsAreUsable()` → `loadProviderCatalogue()` doesn't know the provider (`deletedAt: null`), so Close, Correct and Replace all answer `[0].providerName: provider 'X' is not configured`. Recovery is re-activate, close, retire again.
- Fix: say close the windows first, and on Settlement Windows lock the rows of a provider missing from `common/div?div=PROVIDER`, with a hint to re-activate it.
- ✅ **Fixed in `72b523f`**, exactly as above. The confirm also names how many windows are in force.
  - Two small edges: while the provider list is still loading, every row reads as retired; and upcoming windows aren't counted in the confirm, though they become just as unclosable.

**5. The provider list is missing `SBI` and `NOBU` (row 58), small — added 2026-11-29, from `7bd58d8`/`79ed2bf`.**
- `ProviderNameEnum` now has six names. The frontend's `ACTIVATABLE_PROVIDER_NAMES` has the three commercial ones from before, so neither new provider can be activated from the screen.
- Neither is ready for traffic:
  - **SBI:** `SBI_BASE_URL` is empty, there is no status checker and no fake, and the signature isn't reproduced yet (`docs/upstream/sbi.md` §6).
  - **NOBU:** `PurchaseQrisService.route()` doesn't route to it.

  So the frontend will add both, marked as not yet integrated.
- This is the copy drifting that the first optional idea below exists to prevent.

**6. The overlap banner counts overlaps that have already ended (row 61), small — added 2026-11-29, from `f91ce2c`.**
- `overlapStartByMethod` keeps any pair whose effective periods ever overlapped. After an admin resolves a clash by closing one window (`effectiveTo` = now), the pair still overlapped in the past, so the banner keeps its present-tense "can't settle" warning for good.
- Fix: drop a pair once `min(aEnd, bEnd) <= now`.

**Nothing for the backend.** Two optional ideas, not defects, both built 2026-12-03:
- an endpoint that lists `ProviderNameEnum` would spare the frontend its copy of the names (item 5 is the first time it drifted). ✅ `GET super-admin/provider-names` (B24);
- `assertProvidersCanRetire()` could refuse a provider that still has an in-force or upcoming window, as it already does for active base fees. That would make item 4's ordering the backend's error message (2026-11-23 block). ✅ Built (B25).

---

### D36 — self-service change-password and edit-profile: no such route exists yet → **settled 2026-12-01: both routes built (B11)**

> **Settled 2026-12-01 (B11).** Both routes are built to the contract below, with the 2026-11-29 corrections at its end. Three differences:
> - **ADMIN needs 16 characters as well as SUPER_ADMIN.** `CreateAdminDto` creates admins at 16, so 8 would let one drop below that. AGENT and MERCHANT keep 8.
> - **A named principal still on `UNSET_PASSWORD` gets a 409** pointing to `POST super-admin/reset-password`, rather than having its provisioning password checked here.
> - **A password changed between the check and the write is a 409.** The write is conditional on the hash that was checked.
>
> Tokens already issued stay valid until they expire. The full behaviour is in the 2026-12-01 block and B11 of `new-task-backend.md`.

`named-principals.md` §7: "Rotation. The password-change API is still needed:
'change my own password' requiring the current one, and a SUPER_ADMIN-only
'reset someone else's' that forces a change on next login. There is no
password endpoint in the dashboard today." The SUPER_ADMIN-reset half shipped
as row 55 (`e8fc4da`). This is the other half, plus a matching profile-edit
endpoint — both self-service, both scoped to the caller's own row.

Found/decided 2026-11-24, while answering D29's password question. Row 4
(`GET user/profile`) is the only user-profile route today; My Profile's edit
and change-password forms have existed in the frontend's source since
`0021acb` (2026-11-16) but stayed hidden behind `SHOW_PROFILE_EDIT` /
`SHOW_CHANGE_PASSWORD` flags for exactly this reason. Both flags are gone now —
the frontend calls both routes unconditionally, against its own mock
(`fake/profile.fake.ts`), so the UI is live in dev without you.

**1. `POST user/change-password`.** Body `ChangePasswordDto { currentPassword: string, newPassword: string (min 8) }`. Verify `currentPassword` against the caller's own password hash — this is the one check the mock does **not** do (same convention as login, "password is ignored, any value works" — fine for a dev mock, wrong for the real route). 401 on a mismatch. On success, hash and store `newPassword` on that same row. No session invalidation behaviour is specified by the frontend either way; your call.

**2. `PATCH user/profile`.** Body `UpdateProfileDto { name: string, email: string }`, returning the same `ProfileDto` shape row 4 already returns (so the frontend's existing read model and query-invalidate-on-save both just work). Two writes:
- `email` → `User.email`. Reuse `@EmailUnique()`, excluding the caller's own row (the validator already needs this shape for registration; confirm it supports an exclusion before reusing it verbatim for an update).
- `name` is **one wire field**, mapped to whichever column is that caller's own display name — the frontend does not know or care which: `AdminDetail.fullname` / `AgentDetail.fullname` for ADMIN/SUPER_ADMIN/AGENT, `MerchantDetail.businessName` for MERCHANT. Same per-role split `ProfileDto`'s read side already has (row 4), just mirrored onto the write.

**Not in scope for this endpoint:** phone, address, bank details, NPWP/NIK — those stay on their existing admin-facing update routes (rows 10/14, `patchAgent`/`patchMerchant`). This is self-service identity only: your own login email, and your own display name.

**Nothing for the backend to design here** — the contract above is the whole of it, and the frontend is already built and tested against a mock implementing exactly these two shapes (see §2.9, rows 65-66).

**Corrections, 2026-11-29** (checked against the code; these override the text above where they differ):
- **A wrong `currentPassword` is a 422, not a 401.**
  - The frontend's ky hook (`src/utils/ky/hooks.ts`) treats every 401 as an ended session and sends the user to the login page, so a mistyped old password would log them out.
  - Answer `ApiError.validationFailed({ currentPassword: 'does not match' })`. The existing hook shows `error.fields` as a toast.
  - The frontend will make its mock reject a wrong value the same way, since it currently accepts any.
- **The email check needs an exclusion.** `EmailUniqueValidator.validate()` runs `user.findFirst({ where: { email } })` and passes only when nothing matches. It has no exclusion, and the form always sends `email`, changed or not. So check in the service, ignoring the caller's own row, or add an exclusion-aware variant.
- **Minimum length.** `newPassword (min 8)` is the registration minimum. `ResetPasswordDto` is `@MinLength(16)`, and `named-principals.md` §5.2 requires 16 in production for the named principals. Use 16, at least when the caller is SUPER_ADMIN. The frontend's field rule follows whatever you choose.
- **Not an issue:** the JWT carries `userId`, `profileId` and `role` (`AuthInfoDto`), not the email. An email change doesn't affect the current session; the next login uses the new email.
- **Frontend side, decided:** the forms stay shown unconditionally, no gate put back - against the real backend every Save and password change answers 404 until these two routes exist. Accepted for now rather than hidden again, since building them is the next step.

### D37 — login and sessions: no per-account throttle, irrevocable tokens, a timing leak, query-string credentials, public Swagger → **open, found 2026-12-06 (B32)**

Found by the frontend's 2026-12-06 security check, while removing a login-form rule that had locked out valid passwords. See that day's update block for what was checked and found sound; this entry is what was not.

- **Throttling:** `POST login` has no limit of its own, only the ingress's 20 requests a second per IP. Add `@nestjs/throttler` per email and per IP, in Redis, as `throttler.md` §3 already recommends for `apps/dashboard`.
- **Revocation:** tokens last 12 hours (`JWT_ACCESS_TOKEN_EXPIRE`), and `JwtStrategy.validate` returns the payload unread. Decide between a `tokenVersion` on `User` signed into the token and a Redis deny-list (`new-task-backend.md` Open decisions question 11), then add a `POST logout` that revokes.
- **Timing:** `validateUser` returns `null` without hashing when the email is unknown. Verify against a fixed dummy argon2 hash instead.
- **Query-string credentials:** `passport-local` falls back to `req.query` for both fields, and `req.url` is logged. Read `req.body` only, and refuse a non-string field with a 400 (see D7).
- **Swagger:** `/swag-rwz` is mounted in every environment. Turn it off in production, or put it behind auth.
- **`GET permissions`:** make it and `/:id` admin-only now that the frontend has switched (D8, B17).

**Who acts:** you. The frontend's half, security headers in `nginx.conf`, is ✅ done (2026-12-06, `47f989f`); it tracks the `POST logout` call as its W18, waiting on this entry's second item.

---

## 6. Deliberate deviations from legacy

Everything else is a faithful port. These four are intentional, and each is behaviour-preserving:

1. **`ApiError`** drops legacy's `DependencyErrorContext` / dependency-failure factories. Those existed to describe inter-service TCP call failures; the dashboard makes no such calls.
2. **`PrismaClientKnownExceptionFilter`** is a lookup map covering request-time codes (P1xxx connection, P2xxx query engine) instead of legacy's ~90-case switch. The P3xxx (migrate), P4xxx (db pull) and P6xxx (Accelerate) branches it also listed are unreachable from a request handler. Unmapped codes still return their code as `PRISMA_<code>`. It also strips Prisma's nested `driverAdapterError` from the response — that object quotes raw SQL and relation names, which is schema disclosure; it stays in the logs.
3. **Profile-table resolution on login** uses an explicit role→profile map keyed on `UserRoleEnum`, rather than legacy's substring test (`role.includes('admin')` checked before `'merchant'`). Identical results for today's eight roles — it only works in legacy because of the check order, so a future `MERCHANT_ADMIN` would silently resolve to the admin table.
4. **The dashboard's `schema.prisma` is generated, not hand-maintained** — see §6.1.

Also worth noting, in `LocalStrategy`: legacy constructed an `UnauthorizedException` and never threw it, so a bad password fell through as a null user. The port throws.

### 6.1 The merged schema is generated

`apps/dashboard/prisma/schema.prisma` is produced by `apps/dashboard/prisma/merge-schema.js`, which concatenates the auth, config and transaction schemas:

```bash
npm run prisma:merge:dashboard && npm run prisma:generate:dashboard
```

It was previously a hand-copied concatenation, which would silently drift whenever a source schema changed — and did: the Money/Percentage precision rework landed in `apps/config` and `apps/transaction` while the dashboard's copy kept the old types.

The script also owns the enum-collision rename. Config and transaction each declare their own `TransactionTypeEnum` (necessary — Prisma requires every `@@schema` block to be self-contained), but Prisma needs globally unique identifiers within one file. So config's copy becomes `TransactionTypeEnumConfig` with `@@map("TransactionTypeEnum")` pointing back at the real Postgres type. **The rename is local to the dashboard's client; the database is untouched.** If a source schema ever stops declaring a renamed enum, the script fails loudly rather than silently skipping the rename.

The output carries a `DO NOT EDIT` banner. Edit the source schemas, then re-run.

> Reminder: the dashboard **never migrates** — its `prisma.config.ts` throws on any `migrate` invocation, and no `prisma:migrate:*:dashboard` script exists. Each owning app migrates its own tables. See D10.

## 7. Progress

- [x] Frontend endpoint inventory (41 called, 38 in scope, mapped to legacy modules)
- [x] Migration plan + DTO conventions (this doc)
- [x] `shared/` foundation — `ResponseDto`, pagination, `ApiError` + exception filters (incl. Prisma), `ResponseInterceptor`, `CustomValidationPipe`, money/date decorators, `DtoHelper`
- [x] `auth/` foundation — `JwtConfig`, JWT + local strategies, `JwtAuthGuard`/`RolesGuard`, `@PublicApi`/`@Roles`/`@CurrentAuthInfo`, `POST /login`
- [x] Schema merge automated (`prisma:merge:dashboard`); Money/Percentage precision synced from the source schemas
- [x] `libs/date-time` removed, `DateHelper` moved into the dashboard
- [x] **`user`** — `GET user/profile`, `POST user/admin/register-merchant`, `POST user/admin/register-agent` (endpoints 4-6); since 2026-12-01 also `PATCH user/profile` and `POST user/change-password` (rows 65-66, B11)
- [x] **`permission`** — `GET permissions`, `GET permissions/:id` (endpoints 2-3); since 2026-12-03 also `GET permissions/me` (B17), which the frontend switched to on 2026-12-04, so the other two can turn admin-only (D8, B32 part 6)
- [x] **`agent-detail`** — list, dropdown, by-userId, update (endpoints 7-10)
- [x] **`merchant-detail`** — paginated list + filter, dropdown, by-userId, update (endpoints 11-14)
- [x] **`merchant-signature`** — secret rotation, webhook URL registration (endpoints 15-16)
- [x] **`config-common`** — `GET common/div` (endpoint 18)
- [x] **`config-agent`** — `GET agent/:agentId/merchants` (endpoint 17)
- [x] **`config-fee`** — `GET fee/config` (endpoint 19)
- [x] **`config-merchant`** — config, fee upsert, shareholder upsert (endpoints 21-23); the leftover interval route (endpoint 20) was removed on 2026-12-03 (B30)
- [x] **`balance`** — 3 aggregates + 2 per-holder (endpoints 24-28); since 2026-12-02 also `POST` and `GET balance/adjustment` (B12), whose screen the frontend built on 2026-12-06 and whose DTO it confirmed field by field the same day
- [x] **`purchase` / `topup` / `withdraw` / `disbursement`** — listings (endpoints 29, 30, 34, 36); since 2026-12-02 also `POST transactions/disbursement/resolve` and `GET transactions/disbursement/stuck` (B10), whose screen the frontend built on 2026-12-06 and whose DTO it confirmed the same day; since 2026-12-03 resend callback is real for purchases and payouts (rows 42, 45, B9)
- [x] **`settlement`** — settled / unsettled (endpoints 37-38); since 2026-12-03 also `GET settlement/runs`, `/runs/stuck` and `/runs/:runId/batches` (B18), whose screens the frontend built on 2026-12-06 and whose DTOs it confirmed field by field the same day, and `POST settlement/settle` (row 48, B8), which queues runs under each merchant's policy
- [x] **The 3 transaction write endpoints** (31, 32/33, 35): `POST transactions/topup`, `POST transactions/topup/{approve,reject}`, `POST transactions/withdraw`. Built 2026-11-30, together with real withdrawal approve and reject (rows 40, 41); `API` approval is left to B31

**38 of 38 endpoints ported** (2026-11-30). The write path is done, apart from withdrawal approval by `API` (B31) and the stubbed callback actions (rows 42–48). *2026-12-01: those are decided (B8, B9). Notify merchant is built (rows 44, 47), refresh status answers 422 until B10 (rows 43, 46), and settle and resend callback are removed (rows 42, 45, 48).* *2026-12-03: settle and resend callback are restored and built (rows 42, 45, 48). Only refresh status (rows 43, 46, B10) and `API` approval (B31) are left.*

### Why the 3 write endpoints were open (history: built 2026-11-30)

> **Built 2026-11-30.** Both blockers are gone:
> - **Fee calculation** is a dashboard-local splitter (`modules/transaction-shared/fee-split.ts`), reading fee config straight from the database. There is no TCP, per §1.
> - **The ledger** is `@app/balance`.
>
> The withdrawal fee direction asked about below is answered: fees go on top, and `netNominal` is reserved.

Two reasons — one structural, one blocking.

**Structural:** each pulls in a subsystem the dashboard doesn't have yet.

| Endpoint | Depends on |
|---|---|
| `POST transactions/topup` | **Fee calculation.** Legacy calls config-service over TCP (`calculateTopupFeeConfigTCP`) to split a nominal into merchant / agent / provider / internal cuts. The dashboard has no TCP, so this means porting config's fee calculators — the four ~95%-duplicated services the earlier audit flagged for consolidation. |
| `POST transactions/topup/approve` | **The balance ledger** — now `@app/balance`'s `post()`/`reserve()`, not the append-only `MerchantBalanceLog`/`AgentBalanceLog`/`InternalBalanceLog` inserts this row originally described. See the update below. |
| `POST transactions/withdraw` | Both of the above. |

`POST topup/reject` is a one-line status update and could land immediately, but shipping reject without approve isn't useful.

**Blocking, originally D17 — fixed 2026-10-12, no longer blocking in the way this paragraph describes.** Reading the legacy write path turned up three defects that affect money. Porting faithfully would reproduce them; correcting them changes financial behaviour — that needed a decision before this code could be written. It got one: `@app/balance`'s `reserve()`/`post()` (D22) solves all three, proven live in the purchase and disbursement paths (D17). What was a decision is now a known, working pattern with a reference implementation two files away (`disbursement-common.service.ts`'s `reserveTransaction`/completion/failure methods) — these three endpoints are blocked on implementation effort now, not on waiting for a call to be made.

Also unresolved as of this doc's last full pass, and it changes the ledger arithmetic: **for a WITHDRAW, is `netNominal` greater or smaller than `nominal`?** Legacy records `changeAmount: nominal` but debits `balanceActive.minus(netNominal)`, which is only correct if withdrawal fees are added on top rather than deducted. That matches the earlier audit's note ("deducted for PURCHASE/TOPUP, added on top for WITHDRAW/DISBURSEMENT") but was worth confirming rather than assuming — backwards, it leaks the fee to the merchant on every withdrawal. **Confirmed correct for DISBURSEMENT** by `ddb6778`'s implementation and its commit message ("`netNominal` is `nominal` plus fees for a disbursement, where the pay-in side subtracts them... reserving `nominal` would have let every payout overdraw the merchant by exactly the fee") — WITHDRAW is architecturally the same payout direction, so the same answer should hold, but this is inferred from DISBURSEMENT's now-shipped behavior, not yet proven by a WITHDRAW implementation that doesn't exist yet.

The controllers carry a comment at the spot where each endpoint belongs.

### End-to-end verification (real database)

Against a local Postgres with all three schemas pushed (29 tables) and a seeded `ADMIN_SUPER`:

| Check | Result |
|---|---|
| `POST /login` | 200, returns JWT + `authInfo` |
| `GET /user/profile` | 200, admin block populated, agent/merchant null |
| `GET /permissions` | 200, permission list |
| `POST /user/admin/register-agent` | 201 — `auth.User` + `auth.AgentDetail` + `config.Agent` all created |
| `POST /user/admin/register-merchant` | 201 — `auth.User` + `MerchantDetail` + `MerchantSignature` (clientId `3-<uuid>`) + `config.Merchant` (`settlementInterval` 60, not the 120 default) |
| `config.AgentShareholder` after admin-registered merchant | **empty**, correct — the registrar is not an agent |
| Duplicate email | 422 `email is already registered` |
| `MERCHANT` token on an admin route | 403 naming the role |
| Unauthenticated on any route | 401 in the standard envelope |
| **Audit trail** | `createdBy = 1` stamped on every row the admin created — confirms JwtAuthGuard → CLS → Prisma extension |
| **Transaction rollback** | Forced a `config.Merchant` PK collision mid-registration: 409 returned, **zero** orphaned `User` / `MerchantDetail` / `MerchantSignature` rows |

That last row is the one legacy could not guarantee: auth committed its own transaction, *then* made a TCP call to config, so a config failure left an orphaned user with no merchant config.

Both `config.TransactionTypeEnum` and `transaction.TransactionTypeEnum` exist as separate Postgres types in the pushed database, confirming the merged-schema `@@map` rename targets real types.

> Local test data: roles `ADMIN_SUPER`/`AGENT`/`MERCHANT`, `admin@manapay.id` / `password123456789`, plus one seeded agent and merchant. Wipe with
> `DROP SCHEMA auth, config, transaction CASCADE;` then re-push.
>
> **Superseded.** Those rows were hand-made before the seeders existed, and the role
> names predate ROLE being cut to six. A local database now comes from
> `npm run prisma:seed:auth:dev` then `npm run prisma:seed:config:dev` (auth first -
> config resolves its ids from `auth.User`). See [§8](#8-seeding).

**agent-detail / merchant-detail**, same database:

| Check | Result |
|---|---|
| `GET /agent-detail`, `/dropdown`, `/:userId` | 200, flattened AgentDetail + User |
| `GET /merchant-detail?page=1&size=10` | 200 with `pagination` populated |
| `businessName` filter | case-insensitive partial match; 1 hit for `toko`, 0 for `zzz` |
| `PATCH /agent-detail/update/:userId`, detail fields only | 200; nulls dropped, untouched fields preserved |
| `PATCH` **with `email` + `password`** | 200 — email updated on `auth.User`, password re-hashed, **and the agent then signed in with the new credentials** |
| Same for merchant | 200, email and businessName both updated |
| `GET /agent-detail/999` | 404 `Agent not found` |
| Legacy's update approach, run directly | `PrismaClientValidationError: Unknown argument 'email'` — confirms D11 |

**merchant-signature + config modules**, same database (seeded 2 banks, 3 providers, 2 payment methods, 2 base fees):

| Check | Result |
|---|---|
| `common/div?div=BANK` | 200, banks as `{name: code, explain: name}` |
| `?div=PROVIDER` | 200, **INTERNAL excluded** as intended |
| `?div=PROVIDER_TOPUP` | 200, fixed single INTERNAL option |
| `?div=PAYMENT_METHOD_PURCHASE` | 200, filtered by `transactionTypes has PURCHASE` |
| `?div=BOGUS` | 422 |
| `GET /fee/config` | `feeProviderFixed: "500.00"` (Money 2dp), `feeProviderPercentage: "0.7000"` (Percentage 4dp) |
| `GET /merchant/:id/interval` | 200, `settlementInterval: 60`, null date renders null |
| `GET /merchant/:id/config` | 200; `merchantFeeConfig: null` where no override, `agentShareholders: null` when empty |
| `POST /merchant/:id/provider` | 201; `"100"` → `"100.00"`, `"0.1"` → `"0.1000"` on read-back |
| Action `D` in a batch | 201, override row removed |
| `POST /:id/agent-shareholder` summing 60% | rejected: *"Sum of agent shareholder percentage must be 100%"*, `fields` reports `"Current sum is 60.0000%"` |
| Same summing 100% | 201 |
| `GET /agent/:id/merchants` | 0 before the shareholder link, 1 after — the cross-schema join that replaced legacy's TCP call |
| Merchant rotates secret twice | new key returned each time; DB confirms `secretKey` = 2nd, `previousSecretKey` = 1st |
| `register-webhook-url` with a bad URL | 422 |
| Money with 14 integer digits | 422 at the API boundary, not a Postgres overflow |
| Percentage 150 | 422 |
| `GET /merchant/999/config` | 404 |

**balance + transaction listings**, same database (seeded 3 purchases incl. one 30 days old, plus topup / withdraw / disbursement and balance logs):

| Check | Result |
|---|---|
| `balance/merchant/3` | `149300.00` / `25000.00` — picked the newer TOPUP row over the older settlement row |
| `balance/agent/2`, `aggregate/internal` | correct snapshots |
| `aggregate/internal?providerName=NOPE` | zeroes, not an error |
| `balance/merchant/999` (no rows) | zeroes, not a 404 — no movement yet is a zero balance |
| `transactions/purchase` default window | 2 of 3 rows; the 30-day-old one correctly excluded |
| Same with an explicit 60-day range | all 3 |
| Purchase row shape | `nominal: "100000.00"`, `totalFeeCut: "700.00"` (500 + 200 from feeDetails), `createdAt: "2026-08-10T20:37:41+07:00"`, `feePercentage: "0.0000"` |
| `topup` / `withdraw` / `disbursement` listings | 1 row each, correct fields |
| `settlement/settled` vs `unsettled` | correctly split the two successful purchases by `settlementAt` |
| `status=PENDING` filter | returned only the pending row |
| `merchantId=3` on withdraw | matched `userId` 3 — withdrawals key on userId, not merchantId |
| `status=NOPE` | 422 |
| `from=notadate` | 422 `Field 'from' must be a valid date-time` |

### Standing checks

- `nest build` clean for **all five apps** (dashboard + the four transactional ones — confirms the shared-lib changes didn't regress anything).
- `eslint` clean (0 errors, 0 warnings) across `apps/dashboard` and `libs/configuration`.
- App boots; every route maps; Redis connects; Prisma reaches Postgres.
- DTO decorators tested against a **real Prisma `Decimal`**: `10000.5` → `"10000.50"`, `9750` → `"9750.00"`, 4-dp percentage `2.5` → `"2.5000"`, `Date(2026-08-10T10:32:41Z)` → `"2026-08-10T17:32:41+07:00"`. Validation rejects too many decimals, negatives, over-wide amounts, and percentages over 100.

> Two things worth remembering:
> - Prisma's `Decimal` is a **different class** from the app's `decimal.js` — `instanceof` returns false across the two. The money transform converts via `toString()` for exactly this reason.
> - `nest build` can report an error and **still emit output**. A red build here does not guarantee `dist/` is stale, which can mislead while debugging.

### Dependencies added

`@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`, `passport-local`, `argon2`, plus `@types/passport-jwt` / `@types/passport-local` — the same set legacy uses. `JWT_*` variables added to `apps/dashboard/.env.example` and `.env.local`; the access-token secret must match the auth service's, since the dashboard verifies tokens that service issues.

---

## 8. Seeding

Three seeders, one per schema-owning app. The dashboard has none — it owns no tables.

```bash
npm run prisma:seed:auth          # engine only
npm run prisma:seed:auth:dev      # engine + dev fixtures
npm run prisma:seed:config        # nothing to do, and says so
npm run prisma:seed:config:dev    # dev fixtures
npm run prisma:seed:transaction      # nothing to do, and says so
npm run prisma:seed:transaction:dev  # dev fixtures
```

**As of 2026-11-09 the transaction seeder has no engine tier either**, and for
two independent reasons. A production `transaction` schema is correct precisely
when its tables are *empty*, because almost everything in it is a record of
something that happened. And the `settlement` schema riding along in the same
migrations no longer needs one: `UpstreamSettlementWindow` was seeded there
because the seed was the only way a row could exist at all, and
`POST /super-admin/settlement-window` (**D26**) replaced that. A production
schedule is now transcribed from the partner notice through the API, the same as
base fees and providers.

The four published windows — two MotionPay, two Teleanjar — moved to the dev
tier, where they are a convenience so a development database has plausible
schedules without anyone hand-posting them. The seed's `update: {}` still means
re-running never overwrites a correction made through the API, which matters
more now that the API is where real rows come from. They are seeded before the
dev tier's `auth.User` lookup, because a window belongs to nobody and has
nothing to resolve.

The general rule here was learned from **D27**, one table over: deciding
something stays out of the engine tier is only half the work, because a tier
with no production path leaves production with nothing. `UpstreamSettlementWindow`
has one now. `BusinessDayCalendar` is the remaining table in that shape, and it
is deliberately unbuilt.

`MerchantSettlementPolicy` is not seeded at all — `registerMerchant` creates the
default row in the same transaction as the merchant.

**As of 2026-11-06 the config seeder has no engine tier.** Every piece of config
engine data is written by a migration, so a fresh database holds it after
`migrate deploy` with no seed step at all:

| Migration | Writes |
|---|---|
| `20261105170000_named_principals` | Agent Internal's `config.Agent` row |
| `20261105200000_provider_and_payment_methods` | the INTERNAL provider, the payment-method vocabulary |
| `20261106090000_bank_catalogue` | the 95-row bank catalogue |

`apps/config/prisma/seed/index.ts` stays because `prisma.config.ts` names it as
the seed entry point and `migrate reset` invokes it, but with no `--dev` it
reports that there is nothing to do rather than printing an empty section.

**Order still matters, for the dev tier only.** Config's dev fixtures resolve
`config.Agent.id` / `config.Merchant.id` from `auth.User` by email, so auth runs
first. There is no cross-schema foreign key to enforce this — Prisma cannot
express one across `multiSchema` clients — so the dev tier skips with a message
rather than writing rows that point at users who do not exist. The config
migrations do not depend on the auth seed; `20261105170000_named_principals`
reads `auth."User"` to *assert* that id 22 is `agentinternal@pg.id`, and guards
that check with `to_regclass` so it is a no-op on a database where auth has not
migrated yet.

### Two tiers

| Tier | Contents | Safe in production |
|---|---|---|
| **engine** | auth only: 6 roles, 5 system + 10 scheduler + 5 reserved accounts, `superadmin@pg.id`, `agentinternal@pg.id`. Config has no engine tier — see the migration table above. | yes |
| **dev** | auth: 4 agents + 4 merchants + signatures. config: third-party providers, their config rows, provider fee config, fee overrides, shareholder splits. | **no** — refuses to run under `NODE_ENV=production` |

Engine is the data the system cannot boot without. Dev is everything ported from
the legacy seed to make a fresh local database usable.

Every step is an upsert, so re-running fills in what is missing and never
overwrites a value corrected in the database. Verified: three consecutive full
runs leave identical row counts.

### Things worth knowing

**Agent Internal is engine data, and its id is now pinned.** Merchants used to
be onboarded by an agent, with the internal team signing in as
`agentinternal@pg.id` to do it, and `registerMerchant` gave the registering
agent a 0% `AgentShareholder` row. Since 2026-11-30 (D29 part 3) only
SUPER_ADMIN and ADMIN register merchants, and `registerMerchant` writes no
shareholder row at all. `agentinternal` is still the internal team's agent: an
admin names it as a merchant's shareholder like any other.

Until 2026-11-05 it landed on id 22 by coincidence: the sequence starts at 20
and the auth seed happened to upsert `superadmin` first. Reordering those two
upserts, restoring a dump or importing a legacy user moved it with no error.
`20261105150000_named_principals` now pins both accounts (21 and 22) and the
config side asserts the pairing, so the id is a contract rather than an
accident. Full write-up in `docs/engine/named-principals.md`.

**Permissions are deliberately not seeded.**

**Only INTERNAL is an engine provider.** INTERNAL is the house provider —
transactions settled by us rather than routed out — so it exists everywhere.
Everything else in `ProviderNameEnum` is a commercial integration that exists in
an environment because a contract was signed and credentials were issued, so the
dev tier seeds those. It is derived by subtraction rather than listed, so a new
provider added to the enum lands in dev automatically. Note that
`BaseFee.providerName` is a real foreign key to `Provider.name`, which is why the
dev tier writes its providers before its fee rows.

**Provider fee rates are dev-only, and invented.** Real rates are commercial terms
from a signed agreement and must be entered through the dashboard's fee-config
screens. A production database carrying plausible-looking but fictional rates is
worse than one carrying none — nothing fails loudly, the fees are simply wrong and
every settlement quietly mis-splits.

This is also why `BaseFee` is the one piece of config data with **no** migration,
while everything else in the table above moved into one. The write path is
`POST /super-admin/base-fee` (D25). The dev seed's 9 rows stay dev-only.

**The bank list was de-duplicated.** The legacy list held 97 entries under 91
distinct codes, and `Bank.code` is the primary key — it would have thrown P2002
partway through. Renamed banks collapsed to one entry; Bank NTB / Bank SulutGo were
split across 127 / 128. That resolved list is now
`20261106090000_bank_catalogue`, 95 rows: the 91 banks plus four e-wallet
pseudo-banks. The four are load-bearing — `common/div?div=BANK` and `div=EWALLET`
read one table and split it by testing `code` against `EWalletEnum`, so
`div=BANK` returns 91 and `div=EWALLET` returns 4.

**`--dev` needs a `--` separator.** `prisma db seed` spawns the seed as a child
process and only forwards arguments after `--`. The npm scripts therefore end in a
bare `--`, which looks like a typo but is load-bearing: without it the flag is
swallowed and the dev tier is skipped *silently* rather than erroring.

`prisma migrate reset` also runs these, via `migrations.seed`. It passes no
arguments, so a reset restores auth engine data only — the right default for a
command that just wiped the database. For config there is nothing left for that
step to do: the reset re-applies the migrations, which is where its engine data
now comes from.
