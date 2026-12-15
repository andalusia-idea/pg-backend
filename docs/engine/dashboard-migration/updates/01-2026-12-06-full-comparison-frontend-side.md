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
- **One is still open:** B30's `BASE_FEE_READ_ROLES` waits on the merchant config page loading `fee/config` for admins only. `useProviders()` is still called unconditionally in `config-merchant-provider/index.tsx`, so a MERCHANT can still read every provider's base rates. It is our Open decisions question 26. *(Correction, 2026-12-15: this records 2026-12-06. Their half landed on 2026-12-08, so the sentence above is no longer true of today. The task number it carried is dropped; their list has renumbered twice since.)*
- **D8's frontend half is done,** which unblocks our half: make `GET permissions` and `/:id` admin-only. Nothing calls either one — `fetchPermissionAll()` and `fetchPermissionById()` still have no caller at `f31f0d4`. It is also B32's part 6.
- **D37's frontend half is done:** security headers shipped on 2026-12-06, the same day this task was written. What the frontend still owes on B32 is one call, `POST logout`, once our part 2 gives it something to call.

**Nothing is asked of us by the frontend's own new work:** an AI workflow with Playwright browser tests, a fresh-eyes reviewer and commit guards (`f31f0d4`), and the 2026-12-04/05/06 bug fixes in its tracker (confirm dialogs and double-click guards on money actions, request-driven loading, Bulk Settlement, `page`/`size` on the settlement lists, one toast per error, no secrets in the console, and a login form that no longer refuses valid passwords).

**Its tracker was rewritten from this pass** and re-sorted by status: To do now (T1–T16), Ready to build (empty), Partly done (P1–P6), Done, then Waiting (W1–W18) and backend facts. Our old references to "its To do #N" and "its Optional X" are stale; the new labels are in `new-task.md`. *(Correction, 2026-12-15: those ranges are as of 2026-12-06 and have moved — T1–T13 and W1–W20 as of 2026-12-15. Don't cite one of their numbers at all: name the task, as their own `check-task-references.mjs` advises.)*

---
