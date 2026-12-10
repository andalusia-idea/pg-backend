## Update — 2026-11-09 the settlement-window fix, and a provider can be created in production

One correction and one new pair of endpoints. The correction only matters if
you tried the endpoint announced on Friday.

- **`POST /super-admin/settlement-window` answered 500 to every request.**
  `effectiveFrom` was being deleted before the service saw it, so the handler
  threw on `undefined.toISOString()`. Nothing about the documented request shape
  was wrong — if you sent a valid payload and got a 500, that was us. The
  payload in **D26** now works exactly as written.
- **Same root cause as `isActive` in D25**, one decorator along. Both validation
  pipes run `whitelist: true`, which deletes any property carrying no
  class-validator decorator; `@ApiProperty` is Swagger and `@Transform` is
  class-transformer, and neither counts. Worth knowing as a shape of bug: a
  field you sent is accepted, the response says success, and the value simply
  never arrives. It is now guarded inside the date decorator rather than left to
  each field.

- **`BaseFeeDto` gains `isActive` and `deletedAt`** — additive, nothing
  removed or renamed, and it reaches **three** endpoints:
  `GET /super-admin/base-fee`, `GET /fee/config` and the `baseFeeConfig` inside
  `GET merchant/:merchantId/config`. The one that matters is `/fee/config`: it
  filters only `deletedAt`, so it has always listed **deactivated** fees
  indistinguishably from live ones — which meant the `isActive` switch repaired
  in **D25** had no visible effect through any endpoint at all. It does now. See
  **D25**.
- **Three new endpoints under `/super-admin/provider`** — `POST` to activate a
  partner, `POST provider/retire` to take one out of circulation, `GET` to read
  both states — and the first of them is the reason D25's and D26's endpoints
  work at all outside development. See **D27**. Nothing for you to change
  today; there is a screen worth building when the fee-config screens get a
  sibling.

Backend-only otherwise (`docs/uat` refresh, Teleanjar's windows into the
transaction engine seed). Nothing else reaches your side.

---
