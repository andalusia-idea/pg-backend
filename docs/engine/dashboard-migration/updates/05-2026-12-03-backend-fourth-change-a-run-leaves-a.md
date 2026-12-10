## Update — 2026-12-03 backend (fourth change): a `'*'` run leaves a method's own policy alone (B14, held for review)

This is item 10 of the Suggested order in [new-task-backend.md](../../new-task-backend.md), and the backend half of D34. **It is built but held for the backend dev's review:** it changes what the settlement engine claims. *(Corrected after the push: it was committed on `dev` as `636a870` and pushed with `fdea571`, not on a branch of its own. It is not in `main` yet, and reaches it with the next `dev` → `main` merge. So review it before that merge, or revert `636a870` first if it is turned down.)*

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
