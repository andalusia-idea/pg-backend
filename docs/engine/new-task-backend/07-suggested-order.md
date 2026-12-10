## Suggested order

> **Reordered 2026-12-02,** while the backend dev is unavailable. Items 5–10 need no decision from them: each has its plan settled in this doc, in `settlement-batching-implementation.md`, or in the code it copies. Everything that does need a decision is in [Open decisions](08-open-decisions.md#open-decisions), with the question to ask. The old item 5 (B10 and B12) is now split between items 5 and 6 and that section.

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

**Items 1–10 are done, or built and waiting for review (B14); item 11 is open.** Everything else waits for an answer. The questions are in [Open decisions](08-open-decisions.md#open-decisions), below.

**Any time, no code:** compare the frontend's commits after `f31f0d4` against the backend (see Progress). The 2026-12-06 pass found no drift, so the next one starts from a clean contract.

Each time a task lands, record it in `dashboard-migration.md` (§2 row status, and the D-number it closes), so the frontend's next comparison picks it up.

---
