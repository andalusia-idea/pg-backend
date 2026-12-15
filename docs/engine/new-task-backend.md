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
- **Reordered 2026-12-02:** the [Suggested order](new-task-backend/07-suggested-order.md#suggested-order) now starts with the tasks that need no decision from the backend dev. Everything else is in [Open decisions](new-task-backend/08-open-decisions.md#open-decisions), each with the question it waits on.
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
  - **One frontend note is still open:** B30's `BASE_FEE_READ_ROLES` waits on the merchant config page loading `fee/config` for admins only (Open decisions question 26). *(Correction, 2026-12-15: closed on their side on 2026-12-08 — the page loads it for admins only now, so this is ours to finish. The task number this bullet carried is dropped; their list has renumbered twice since.)*
  - **The frontend's own new work,** for reference: an AI workflow with Playwright browser tests, a fresh-eyes reviewer and commit guards (`f31f0d4`), and the 2026-12-04/05/06 bug fixes its tracker lists. None of it asks anything of us.
- **Remaining:** 15 of the 32 tasks are open, B14 among them until it is reviewed and merged.

Each finished task has a ✅ block under its heading with what was built and where it differs from the plan.

Everything `apps/dashboard` (and, where it reaches the dashboard, `apps/settlement`/`apps/transaction`) still has to do for the frontend to work end to end against the real backend.

**How this list was built:**
- every HTTP call in the frontend's `src/api/*.ts` (75 to the backend, plus 13 to the frontend's own mock and 4 to an external region API) was matched against every route in `apps/dashboard/src/**/*.controller.ts`;
- each matched route was read for stubs, role gates and caller scoping;
- the open items in `docs/engine/dashboard-migration.md` (§2, §5 decisions, §7) and `docs/batch/settlement-batching-implementation.md` (Steps 12–14) were added.

The full call-by-call matrix is in [Appendix A](new-task-backend/10-appendix-a-frontend-calls.md#appendix-a--every-frontend-call-against-the-backend).

**Priority:**
- **P0:** wrong or unsafe today on a screen the frontend already ships. Fix before production.
- **P1:** a feature the frontend already calls or shows. It fails, or does nothing, until built.
- **P2:** backlog, a decision, or hygiene.

---

<!-- split-index: the sections below moved into the files listed here -->

## Contents

Split on 2026-12-10: this file had grown past 40 KB. The text is unchanged — every section
below sits verbatim in its own part under [`new-task-backend/`](new-task-backend/), in the order it
appeared here. Section numbers, decision IDs and task IDs are untouched.

- [Summary](new-task-backend/01-summary.md)
- [P0 — before production](new-task-backend/02-p0-before-production.md)
- [P1 — features the frontend already calls (B4 – B8)](new-task-backend/03-p1-b4-b8.md)
  - [P1 continued: B9 – B12](new-task-backend/04-p1-b9-b12.md)
  - [P1 continued: B13 – B16](new-task-backend/05-p1-b13-b16.md)
- [P2 — backlog, decisions and hygiene](new-task-backend/06-p2-backlog.md)
- [Suggested order](new-task-backend/07-suggested-order.md)
- [Open decisions](new-task-backend/08-open-decisions.md)
- [Hand-off to pg-backend: `fee/config` is an admin read now (B30, Open decision 26)](new-task-backend/09-handoff-fee-config.md)
- [Appendix A — every frontend call against the backend](new-task-backend/10-appendix-a-frontend-calls.md)
