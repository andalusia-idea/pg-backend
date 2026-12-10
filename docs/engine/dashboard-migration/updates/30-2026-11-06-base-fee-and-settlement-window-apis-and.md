## Update — 2026-11-06 base fee and settlement-window APIs, and the config seed loses its engine tier

Backend-only commits (`e0870db`, `41ed637`, `18ee3dc`, `3a776b2`). One item
reaches your side and it is a request-shape change, not a response one — see
**D25** below. **D26** is new surface, nothing breaking.

- **`POST /super-admin/base-fee` now requires `isActive` as a real JSON boolean.**
  It was being discarded before it reached the service, so a create always stored
  `true` and an update could never switch a fee off. Sending it as a string, or
  omitting it, is now a 422. This is the only change that needs anything from you.
- **`GET merchant/:merchantId/config` percentages are no longer rounded.** A
  `Decimal(8, 4)` rate was passing through `.toFixed(2)` first, so `0.7250`
  arrived as `0.7300`. Display-only, no shape change, but if you cached or
  snapshotted those values they will differ now — in the direction of being right.
- **Two new super-admin endpoints**, listed in D25. `GET /fee/config` is unchanged
  and remains the operational read.
- **Two more super-admin endpoints for upstream settlement windows** — when
  each partner closes a transaction window and releases our money. See **D26**.
  Nothing to change; this is a screen you can build when it is wanted.
- **All config engine data now arrives from migrations**, not the seed —
  §8 rewritten. Nothing frontend-visible; it means a fresh database is usable
  after `migrate deploy` with no seed step.

---
