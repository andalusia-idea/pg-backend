## Update — 2026-11-11 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `28aa7ec` against frontend `b77c1af`. **`apps/dashboard` and `docs/batch/*` have no changes** since `96a15dd`, so no request or response shape the frontend uses has moved.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `5c7ffad` | The four seeded settlement windows (MotionPay ×2, Teleanjar ×2) move from the engine tier to the **dev** tier, and `transaction-engine.seed.ts` is deleted | **No code impact, but it matters operationally.** A production database now starts with **no** `UpstreamSettlementWindow` rows for any partner, not just Jatelindo. Every new merchant gets the default `FOLLOW_UPSTREAM` policy (D24), and that policy cannot resolve until the partner's windows are posted through `POST /super-admin/settlement-window` (row 61). This raises the value of the optional settlement-window screen; without it, go-live needs raw API calls per partner |
| `ddd0daa` | `apps/uat-local/test/upstream.spec.ts` covers the settlement-window API end to end | Gives the frontend authoritative examples; rows 61/62 now carry the details below |
| `d6f97c0` | Doc: §8 and D26 corrected for the seed move | — |
| `06803e8` | Doc: the 2026-11-10 frontend-side blocks below, committed | — |

The UAT spec pins down these settlement-window details for a future screen:

- **POST is an upsert on the natural key `(providerName, paymentMethodName, label, effectiveFrom)`.** Re-posting the same key with new times corrects that row in place. A schedule change from a new date is a new row with a new `effectiveFrom`, optionally closing the old one with `effectiveTo`.
- **Rejections and their keys:**
  - `[]` → 400.
  - A duplicate natural key within one request → 400 `Duplicate settlement window`.
  - A provider that is not activated → 422 `[0].providerName` "is not configured".
  - `businessDaysOnly: true` → 422 `[0].businessDaysOnly`.
  - A window longer than 24 hours → 422 `[0].windowStartDayOffset` (e.g. "30 hours").
  - `effectiveTo` not after `effectiveFrom` → 422 `[0].effectiveTo`.
  - An overlap → 422 `[0].label`, either "already stored" (against a stored row, typically a mistyped label) or "also in this request".
  - `"24:00"`, a malformed label, an offset other than −1/0, and a `settlementOffset` over 31 are all DTO-shape 422s.
  - A refused batch writes nothing.
- **GET rows** carry:
  - `id`;
  - `timezone` (`"Asia/Jakarta"`);
  - `businessDaysOnly`;
  - `effectiveFrom`, as `+07:00` ISO;
  - `effectiveTo`;
  - `deletedAt`;
  - the derived strings `window` (`"18:00 (D-1) - 12:00"`, `"00:00 - 00:00"` for a full day) and `releases` (`"H+1 15:00"`; `"H+3 end of day"` when `settlementTime` is `null`).

**Frontend `e2a2073..b77c1af`.** `b77c1af` fixes D30 and both follow-ups from the last pass. `c4bfdaa` only updates `new-task.md`. Checked against `ConfigMerchantService`:

- ✅ **D30 payload and total.** `selectedAgents` now sends every shareholder in local state, mapping `N` → `U`. A new `splitEvenly()` gives 4-decimal shares with the exact remainder on the last row. Manual edits store 4 decimals. The pre-submit check requires the non-`D` total to be exactly 100, compared in integer ten-thousandths. The mock's `POST merchant/:id/agent-shareholder` now applies the same rule and returns the real 400 shape.
- ✅ The fee-percentage inputs now have `max={100}`.
- ✅ The mock's DTO-shape 422s are now keyed by the bare field name of the first failing entry, matching the backend.

**New finding (D31): the rewritten delete/add handlers lose or resurrect deleted shareholders.** `handleDeleteAgent()` rebuilds local state from the non-`D` rows plus the row just deleted, so any **earlier** `D` row is dropped. A merchant with A 50 / B 25 / C 25 where C and then B are deleted submits `A U 100, B D`. The batch totals 100, so the backend accepts it, but C is never deleted, and the stored shares become A 100 + C 25 = 125%. The add handler has the mirror problem: it maps every row, `D` rows included, to `U`, so adding an agent after deleting one brings the deleted one back with a share. This affects both components. It is frontend-only to fix; see D31. *(Fixed later the same day in frontend `bd0c56f`; see the block above.)*

---
