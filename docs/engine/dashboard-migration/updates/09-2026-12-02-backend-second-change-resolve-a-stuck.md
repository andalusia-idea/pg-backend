## Update — 2026-12-02 backend (second change): resolve a stuck payout, and list them (B10, items 2 and 3)

This is the manual half of B10 in [new-task-backend.md](../../new-task-backend.md), item 6 of its Suggested order. A payout the provider never confirmed used to stay PENDING with its money held in RESERVED for good. Now an admin can find those payouts and record what really happened, and the reservation follows.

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
