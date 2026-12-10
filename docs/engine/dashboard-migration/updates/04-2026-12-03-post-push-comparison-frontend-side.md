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
