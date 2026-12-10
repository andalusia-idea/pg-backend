### 2.9 Frontend-first: self-service profile and password change (added 2026-11-24)

Like row 53, these are endpoints the frontend calls that don't exist in
`apps/dashboard` yet — but the opposite direction from row 53's "backend built
it, the UI has to catch up." Here the frontend decided the contract and is
calling it already, against its own mock (`fake/profile.fake.ts`), so My
Profile's edit-profile and change-password UI are both live in dev today.
Needed from you: the two real routes, matching the shapes below. Full write-up
in **D36**.

> *2026-12-01: both are built (B11). ADMIN needs 16 characters as well as SUPER_ADMIN. See the 2026-12-01 block.*

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 65 | POST | `user/change-password` | `users` | `changeMyPassword` (new, `src/api/user.api.ts`) | Any authenticated (own account) | ✅ **Built 2026-12-01 (B11).** 16 characters for SUPER_ADMIN and ADMIN, 8 otherwise; a wrong current password is a 422 | **Backend.** `named-principals.md` §7's "change my own password, requiring the current one." The mock does not check `currentPassword` against anything real (same convention as login — "password is ignored, any value works"); the real route must | `ChangePasswordDto { currentPassword: string, newPassword: string (min 8) }`. Verify `currentPassword` against the caller's own hash first — 401 if it doesn't match, the one case where leaving it unchecked (as the mock does) would be wrong — then set `newPassword` (hashed) on that same row. Nothing else changes. **Corrected 2026-11-29:** answer a mismatch with a 422 on `currentPassword` (`ApiError.validationFailed`), not a 401. The frontend's ky hook sends every 401 to the login page. Use a minimum of 16, at least for SUPER_ADMIN (`ResetPasswordDto`, `named-principals.md` §5.2) |
| 66 | PATCH | `user/profile` | `users` | `updateMyProfile` (new, `src/api/user.api.ts`) | Any authenticated (own account) | ✅ **Built 2026-12-01 (B11).** Email written only when it changed; returns the saved `ProfileDto` | **Backend.** My Profile's edit form (name + email), unhidden now that both this and row 65 exist on the frontend | `UpdateProfileDto { name: string, email: string }`. `email` → `User.email` (reuse `@EmailUnique()`, excluding the caller's own row; **2026-11-29:** the validator has no exclusion today, and the form always sends `email`, so a check that ignores the caller's row is needed). `name` is one wire field mapped to whichever column is that role's display name: `AdminDetail.fullname` / `AgentDetail.fullname` for ADMIN/SUPER_ADMIN/AGENT, `MerchantDetail.businessName` for MERCHANT — the same per-role split row 4's read side already documents. Returns the same `ProfileDto` shape as row 4 |

---
