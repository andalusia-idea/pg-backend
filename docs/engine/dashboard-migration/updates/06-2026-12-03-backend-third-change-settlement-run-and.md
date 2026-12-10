## Update — 2026-12-03 backend (third change): settlement run and batch history (B18)

This is item 9 of the Suggested order in [new-task-backend.md](../../new-task-backend.md). `apps/settlement` writes a `SettlementRun` for each merchant at each boundary of its policy, and a `SettlementBatch` for every 100 purchases it settles. Until now no route showed either, so the only way to see what the engine did, or that it was stuck, was SQL.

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
