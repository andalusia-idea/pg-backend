## Update — 2026-11-05 frontend push (second pass, same day)

Frontend pushed two commits (`457c199..f01cb07`, backend unchanged at `7d9a6c3`) closing out the frontend half of the findings from the first pass below.

- **Balance Step 12 is now fully complete on both sides.** Commit `f01cb07` rewrites `balance.type.ts` to the wire-string `balanceActive`/`balancePending`/`balanceReserved` shape keyed by `agentId`/`merchantId`, exactly matching all five routes, and propagates it through every consumer (home balance cards, merchant/agent lists and detail pages, withdrawal balance display). Rows 24-28 in §2.3 updated below — no frontend action remains on any of them.
- **The "admin profit view" gap is closed.** The same commit adds a `ProfitOverview` card on Home (admin-only), reusing row 24's existing query to show Settled/Unsettled/Reserved/Total, as the design docs asked for. D22's remaining open item is now backend-only: the manual-adjustment write endpoint.
- **The stale `SETTLEMENT_PURCHASE` enum is removed from the frontend** (commit `1ad92ba`), matching the backend's Step 15 removal — nothing left referencing it on either side.
- **`POST settlement/settle`'s no-op stub no longer presents as a real success.** The unsettled page's "Settle" action (row 48) now shows a warning toast stating plainly this is a test action and no balances moved, instead of a misleading success message. The stub itself is unchanged — still backend work whenever that's prioritized.

---
