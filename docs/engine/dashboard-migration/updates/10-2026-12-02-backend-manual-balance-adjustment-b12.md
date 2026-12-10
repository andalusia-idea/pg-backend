## Update — 2026-12-02 backend: manual balance adjustment (B12)

This is B12 of [new-task-backend.md](../../new-task-backend.md), item 5 of its Suggested order. An admin can now correct any holder's balance by hand, with a mandatory reason, and read the history of those corrections. That closes D22's last open item, so D22 is settled.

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
