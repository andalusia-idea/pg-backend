## Update — 2026-11-11 frontend fix `bd0c56f` (second pass, same day)

Frontend fixed D31, found earlier the same day in the pass below, in `bd0c56f` (committed and pushed to `main`). Backend is still `28aa7ec`; `origin/dev` has no newer commits, and `apps/dashboard` and `docs/batch/*` are unchanged since `96a15dd`. Checked against `ConfigMerchantService` and the mock:

- ✅ **Bug 1 (dropped `D` rows) fixed.** `handleDeleteAgent` now carries every existing `D` row through untouched, adding only the newly-deleted one, instead of rebuilding from "not this id and not already `D`" — the change that was silently dropping any row deleted earlier in the session.
- ✅ **Bug 2 (resurrection on add) fixed.** `handleAddAgent` now only removes the target id from the deleted set and resplits `live + the new row`, instead of mapping every row (including `D` rows) to `U`.
- ✅ **Last-shareholder guard added.** The delete button on the last live row is now disabled, since deleting it would make the total 0, which both sides refuse.
- Verified in the browser against the mock: deleting two persisted shareholders in one session now leaves exactly one survivor at 100%, confirmed to hold through save and a full page reload. Adding a different new agent after a delete no longer resurrects the deleted one; deliberately re-adding it afterward correctly brings it back, split evenly among all live agents.

Both components (`config-merchant-agent/index.tsx`, `merchant/components/merchant-detail-agent.tsx`) were updated identically. The commit also adds the locale key `merchant.agentConfig.cannotDeleteLastShareholder` (`en-US`/`id-ID`), used as the disabled button's tooltip, and updates `new-task.md`. See D31's write-up for the before/after.

Re-checked on the backend side, so the fix holds against the real API and not only the mock:

- **`I` on a previously saved agent is safe.** `upsertAgentShareholder()` treats `I` and `U` identically (`agentShareholder.upsert`), so a deliberate re-add sent as `I` updates the existing row. The mock's `upsertMerchantAgentShareholders()` does the same.
- **No stale `D` row can be resent.** The backend's `D` is a strict `agentShareholder.delete`, which fails on a row that no longer exists. The frontend only emits `D` for an agent in the loaded snapshot (`agentsDataSourceOriginal`). A successful save invalidates `["config", "merchant"]`, and the refetch rebuilds both the working set and the snapshot, so a second save never repeats an earlier `D`.
- **Total.** With A 50 / B 25 / C 25, deleting C and then B now submits `A U 100, C D, B D`. That totals 100 and deletes both rows, so the stored total is 100.
- **Typecheck.** A `pnpm typecheck` re-run on `bd0c56f` is clean.

**Still open on the frontend side after this push:**

- No frontend-actionable defect remains.
- D29 part 1, the hardcoded `"password123"`, still waits on a product decision.
- The five optional super-admin screens (§2.7) have not been started. The settlement-window screen (row 61) is recommended before go-live.
- D31's backend question, whether shareholders can be cleared to none, has no answer yet. The frontend now blocks it on its side.

---
