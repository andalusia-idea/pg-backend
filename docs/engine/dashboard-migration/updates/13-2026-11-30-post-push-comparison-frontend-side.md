## Update — 2026-11-30 post-push comparison (frontend side)

This pass compares backend `19af703` with frontend `9d15eaf`, after the push. The backend side covers B1–B3 (`9201475`) and B4–B7 (`ca09b82`), with their docs. The frontend's tracker, `PG-Dashboard`'s `new-task.md`, was rewritten from this comparison: work still to do comes first, and finished work is in Done.

**What was compared:**
- every frontend call against every `apps/dashboard` route, regenerated from both codebases;
- the pages that call the six routes B4–B7 changed, against those routes' services and DTOs;
- `docs/batch/*.md`: unchanged since `a48f9a5`, with nothing new for the frontend;
- `new-task-backend.md`'s open tasks, for which ones have a frontend side.

**The API picture is what the B4–B7 block below predicted:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 53 |
| 🟡 Stub: answers success, does nothing | 7 (rows 42–48: B8, B9) |
| ❌ No route | 6 (4 reconciliation, out of scope per D5; rows 65–66, B11) |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**The frontend hasn't switched to B4–B7 yet.** Nothing changed on it since `9d15eaf`. Against `19af703` today:
- **creates:** top-up create and withdrawal create answer 422, because `nominal` is a number and the withdrawal body is pre-D21;
- **top-up buttons:** Reject on a SUCCESS top-up, and Approve on a FAILED one, answer 409;
- **API approval:** "Approve via API" on a bank withdrawal answers 422.

Nothing wrong is written in any of these cases. The frontend's To do #1–#5 cover them, together with two mock bugs.

**Found in this comparison:**
1. **The six B9 stubs show a success toast.** The admin sees "Callback resent to provider!", "Status refreshed!" or "Merchant notified!", and believes, for example, that a merchant was notified when nothing was sent.
   - **Frontend:** To do #6, to disable the buttons, or warn as Settle does since `1ad92ba`.
   - **Backend:** recorded under B9.
2. **The New Password minimum is 8 for every role,** in the frontend's form and mock, while D36 and B11 require 16 for SUPER_ADMIN.
   - **Frontend:** Optional H.
   - **Backend:** recorded under B11.
3. **Two places still asked the frontend to hide the My Profile forms:** D36's row in §5's Open table, and B11 in `new-task-backend.md`. D36's own write-up records the 2026-11-29 decision to keep them shown. Both are corrected.
4. **Backend tasks with a frontend side were missing from the frontend tracker.** They are now in its Waiting section:
   - B8, the Settle button's future;
   - B17, `permissions/me`;
   - B20, hiding the Reconciliation page, not agreed yet;
   - B24, the provider names;
   - B25, the retire guard;
   - B28, the notification bell;
   - B29, business days.
5. **Stale comments:** `src/api/transaction-withdrawal.type.ts` still says withdrawal approval is a stub. This is folded into the frontend's To do #1.

**Unchanged:**
- every B4–B7 behaviour recorded in the block below;
- the D31, D33 and D34 questions, and D36 (B11 is still the next task);
- the frontend's Optional A–G.

**No backend code changed in this pass.** Only the docs did:
- this block, and D36's row;
- in `new-task-backend.md`: the header, Progress, B9, B11 and B20.

---
