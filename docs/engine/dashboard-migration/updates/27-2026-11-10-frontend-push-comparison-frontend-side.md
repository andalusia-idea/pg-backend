## Update — 2026-11-10 frontend push comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `96a15dd` (no new backend commits; `docs/batch/*` still unchanged since `9786271`) against frontend `e2a2073`, five commits past `f17e16c`. Each frontend fix was checked against the backend source, not just the commit message.

| Frontend commit | What it fixes | Checked against | Result |
|---|---|---|---|
| `5e07d26` | **D28.** Fee-config money/percentage fields are typed `string` on all five DTOs; edits are serialized at the API boundary (`formatFixedDecimals(x, 2)` for money, `(x, 4)` for percentages); reads convert with `Number()` and display percentages at 4 decimals. The mock now emits strings and 422s a JSON number | `money.decorator.ts` (`MONEY_PATTERN`, `percentagePattern(4)`), `upsert-merchant-fee.dto.ts` | ✅ The wire format now passes `@IsMoney()`/`@IsPercentage()`. `formatFixedDecimals` uses `useGrouping: false`, so no thousands separator reaches the pattern. Rows 21/22 → ✅ |
| `c4a0629` | **D29 part 2.** `createAgent()` sends `bankCode: agentData.bankCode` | `CreateAgentDto`, auth schema `bankCode VarChar(10)` | ✅ The hidden form field holds the catalogue code (e.g. `014`), so it fits the column. Row 6 keeps only the password issue |
| `e765b12` | **D25 read side.** `BaseFeeDto` gains `isActive`/`deletedAt`; the provider page has a Status column with an Active/Inactive filter; the merchant fee-config fallback list drops inactive fees | `BaseFeeDto` (`isActive`, `deletedAt` always `null` on `fee/config`) | ✅ Row 19 → ✅ |
| `2596f1e` | Mock only: merchant config is stored per merchant instead of regenerated on every GET | `ConfigMerchantService.findAllConfigByMerchantId` sort order | Nothing to check against the real backend |
| `e2a2073` | `new-task.md` only | — | — |

Three things this check turned up that the frontend commits did not cover:

- **New finding, pre-existing: agent-shareholder saves will often fail the backend's 100% rule (D30, row 23).** Now that the payload passes validation, saves reach `assertShareholderPercentagesTotal()`, which requires the **submitted batch's** non-`D` rows to sum to exactly `100`. The frontend breaks this in three ways. It sends only changed rows: unchanged rows are filtered out. Its auto-split and manual edits store 2 decimals, so three agents get `33.33` each, which sums to 99.99. And its own pre-check only rejects totals **over** 100, and rounds to 2 decimals before checking. The mock never checks the total, so the frontend's live test passed. Fix is frontend-only; see D30.
- **Correction to how this doc described array-body errors (§2.7 intro, D13).** A DTO-shape failure inside a `ParseDtoArrayPipe` body (wrong type, bad pattern) comes back as a 422 keyed by the **bare field name** of the first failing entry, e.g. `{"feeInternalFixed": "..."}`, with no row index. Nest's `ParseArrayPipe` validates entries with `Promise.all` (its default `stopAtFirstError`), and the inner `ValidationPipe` uses `validationExceptionFactory` directly. The `[i].field` keys only come from the service-level checks in `super-admin.service.ts` (unknown provider, unsupported transaction type, overlap, retire refusal). The frontend mock keys its new 422s `0.feeInternalFixed`, which matches neither form. Nothing reads `error.fields` yet, so nothing breaks today. The mock should match whenever a screen starts placing field errors.
- **Minor, frontend: the fee-percentage inputs on the merchant fee-config tab have `min={0}` but no `max={100}`**, so a typed `150` goes out as `"150.0000"` and comes back as a 422. The shareholder inputs already cap at 100.

Still open after this push: D29 part 1 (the hardcoded `"password123"`, which waits on a product decision), D30, and the five optional super-admin screens (§2.7). `docs/engine/named-principals.md` §7 still says `RolesGuard` is unregistered.

---
