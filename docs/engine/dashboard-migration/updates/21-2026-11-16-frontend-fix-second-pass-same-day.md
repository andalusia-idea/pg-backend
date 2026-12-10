## Update — 2026-11-16 frontend fix (second pass, same day)

Frontend wired the settlement-policy tab to D32's contract (D33), found earlier the same day in the pass below. Checked against `ConfigMerchantService` and `UpsertMerchantSettlementPolicyDto`:

- ✅ **Request shape fixed.** The POST now sends an array, always including the required `businessDaysOnly: false`. The type is renamed `UpsertMerchantSettlementPolicyDto` (from `CreateMerchantSettlementPolicyBody`), matching the DTO name.
- ✅ **Effective From added**, defaulting to now, sent at whole-second precision with an explicit offset (`dayjs(v).startOf("second").format()`), so a correction's round trip actually matches the natural key.
- ✅ **Correct-in-place added.** A new "Correct" action on every row (current, upcoming, history) disables both `paymentMethodName` and `effectiveFrom` - both part of the natural key - and resends `effectiveFrom` exactly as the GET returned it. The end-date field starts blank even when correcting, so leaving it untouched omits the key rather than risking a `null` that would re-open a superseded row.
- ✅ **Listing caught up.** `MerchantSettlementPolicyDto` gained `releases`/`deletedAt`; the screen now splits Current/Upcoming/History instead of showing a future-dated row under History.
- ✅ **Role gating added.** The whole tab, not just its write actions, is now hidden for any role but `adminSuper` - a merchant can no longer reach the admin-only routes at all. No frontend `ADMIN` role exists yet, so today this also hides it from a hypothetical ADMIN login; tracked as a known gap, not re-opening D33. *(Closed 2026-11-19, `ea57c4e`: the frontend has an `ADMIN` role, and the tab admits SUPER_ADMIN and ADMIN, matching `MERCHANT_TERMS_ROLES`.)*
- ✅ **Mock brought to the same contract**, including the business-rule 422s checked across the whole batch, the DTO-shape 422s keyed by the first failing entry's bare field name, the "a later schedule already starts" refusal, and the empty-array/duplicate-key 400s.
- Verified in the browser against the mock, with state persisting correctly across page reloads: adding `FIXED_DELAY` T+2 for `'*'` correctly superseded the prior active row, closing it in history at exactly the new row's `effectiveFrom`; correcting the new row's `delayDays` kept the identical `effectiveFrom` and stayed the sole active row; the superseded rows stayed closed throughout; submitting `FIXED_DELAY` with no `delayDays` left the save blocked.

Committed on the frontend as `1a2bf47`. Not done this pass, left as a disclosed gap: mapping business-rule field errors onto the specific form field, rather than relying on the existing global toast that already joins them into one line.

**Also on the frontend, `0021acb`: My Profile is rebuilt as a read-only view (row 4).** Its "Save" and "Change Password" used to show a fake success toast with no request behind them. That matches the backend: `UserController` serves `GET user/profile` and nothing else for the signed-in user, with no update-profile, change-password or avatar-upload route anywhere in `apps/dashboard`. The edit form and password modal are hidden behind flags until those routes exist, and the profile types now carry `bankCode` (`4d1a0f8`). No backend action is implied; the missing change-password route is already noted under D29.

---
