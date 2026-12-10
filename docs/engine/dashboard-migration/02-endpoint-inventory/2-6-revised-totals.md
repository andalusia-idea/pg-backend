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
