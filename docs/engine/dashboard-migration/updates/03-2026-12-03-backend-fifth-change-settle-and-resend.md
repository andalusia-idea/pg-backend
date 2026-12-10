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
