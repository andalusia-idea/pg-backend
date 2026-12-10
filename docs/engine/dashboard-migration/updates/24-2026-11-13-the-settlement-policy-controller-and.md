## Update — 2026-11-13 the settlement-policy controller, and where it lives

`MerchantSettlementPolicy` finally has a write path, which closes the last thing
**D24** left open. The table has existed since the `settlementInterval` integer
was retired, the settlement enqueuer and runner read it, and
`auditTrailExtension` covers it — but the only writer in the tree was
`registerMerchant`, creating the default `FOLLOW_UPSTREAM` row on `'*'` and
never coming back. A merchant's terms were therefore fixed at registration,
which left `INSTANT`, `FIXED_DELAY` and `SCHEDULED` unreachable in production
however the contract was written.

**It is deliberately not under `/super-admin`.** The routes are `POST` / `GET
/merchant/:merchantId/settlement-policy`, beside the fee and shareholder writes
in `ConfigMerchantController`, because per-merchant commercial terms are an
ADMIN's job — the same reasoning that puts `MerchantFee` there. Upstream
settlement *windows* stay in super-admin: those are partner-wide and describe
someone else's schedule, not this merchant's deal.

**For the frontend:** your policy configuration page can come off its mock. Rows
63–64 in §2.8 have the contract; the full write-up is **D32**.

---
