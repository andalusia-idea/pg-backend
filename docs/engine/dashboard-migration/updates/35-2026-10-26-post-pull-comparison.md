## Update — 2026-10-26 post-pull comparison

Compared the latest dashboard source and DTOs with the frontend and all five files under `docs/batch/`. Commits `2bef704`, `aaef4c2`, and `409adcc` implement cleanup after settlement and update the dashboard reads.

- **Step 15 cleanup landed.** The legacy balance-log tables, reconciliation columns, merchant settlement interval columns, provider reconciliation-time columns, and `SETTLEMENT_PURCHASE` enum value were removed by migrations. Dashboard DTOs dropped `reconciliationAt`; config responses dropped `settlementInterval`/`lastSettlementAt`.
- **Dashboard Step 12 is partially delivered.** `BalanceService` now reads and aggregates `BalanceSnapshot` and all balance responses add `balanceReserved`. Admin profit and manual adjustment/history endpoints/screens, plus run/batch read APIs, are still absent. Update the frontend for `balanceReserved` and the removed response fields.
- **Backend defect to fix:** `checkBalanceAgent()` in `apps/dashboard/src/modules/balance/balance.service.ts` filters `BalanceSnapshot` with `BalanceHolderTypeEnum.MERCHANT`, so per-agent balances can return the wrong holder's rows. It should use the agent holder type.
- **D15 is resolved** by aggregating snapshot buckets; there is no transaction-type filter to diverge between aggregate and per-holder balances. **D22 is partially resolved:** balance reads migrated, but the agent filter defect and deferred balance writes/admin features remain.
- **D24 is resolved.** Backend interval fields were removed from the legacy GET DTOs in this pull; frontend creation had already stopped sending `settlementInterval`.
- **Transaction listing contract changed:** `reconciliationAt` was removed from purchase, top-up, disbursement, and withdrawal DTOs. The frontend still declares/renders it in its corresponding transaction and legacy settlement views. The separate reconciliation module remains out of scope; check its own service contract independently.
- **The frontend's `SETTLEMENT_PURCHASE` enum is stale** after the backend removed that value. The `EWALLET` mock split remains fixed.
- The older manual `POST /settlement/settle` is still a no-op stub, while the frontend still presents a success message. Scheduled settlement Steps 10–11 remain live. The new run/batch records still have no dashboard read routes.
- The merchant policy UI remains mock-backed pending a real dashboard controller. D3 authorization enforcement and D19 reference-field mapping remain open. D18 frontend cleanup is complete; D21 remains open only for withdrawal create/approval request behavior.

The current actionable frontend list is in `PG-Dashboard/new-task.md` (2026-10-26 post-pull). The implementation guide's Steps 13–14 remain planned; its Step 15 status should be read as complete from this pull, and Step 12 as partial rather than wholly unstarted.

---
