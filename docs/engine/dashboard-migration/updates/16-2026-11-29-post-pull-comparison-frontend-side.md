## Update — 2026-11-29 post-pull comparison (frontend side)

This pass compares backend `79ed2bf` with frontend `cdb3dcb`.
- **Backend:** 2 commits past `742aa16`. Neither touches `apps/dashboard`, `docs/batch/*` or this doc, so every row in §2 stands as it was.
- **Frontend:** 3 commits past `fcb2605`. The first two close the D35 follow-ups; the third is what the 2026-11-24 block below describes.
- Read in source for this pass:
  - `user.controller.ts`, `user.service.ts` (`registerMerchant`), `user-profile.service.ts`, `dto/create-{agent,merchant}.dto.ts` and `validator/email-unique.validator.ts`;
  - `auth.constant.ts` and `auth-info.dto.ts`;
  - `super-admin.service.ts` and `reset-password.dto.ts`;
  - `enqueuer.service.ts`;
  - `microservice.{enum,constant}.ts` and `config-dev.seed.ts`;
  - the payout and QRIS `route()` methods, and `docs/upstream/sbi.md`;
  - `named-principals.md` §5.2 and §7.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `7bd58d8` | SBI as a third payout upstream: DANA, OVO and ShopeePay at open amounts | **Frontend work (D35).** `SBI` joins `ProviderNameEnum`, and the frontend's hand-kept `ACTIVATABLE_PROVIDER_NAMES` doesn't have it, so Super Admin can't activate it. Not ready for traffic yet (`docs/upstream/sbi.md` §6), so the frontend will mark it as not integrated |
| `79ed2bf` | Nobu auth and signature | Same as above for `NOBU`. Nothing routes to it: `PurchaseQrisService.route()` handles MOTIONPAY only |

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `72b523f` | The retire confirm says to close windows first and names how many; a retired provider's window rows are tagged with Correct/Replace/Close disabled | `assertSettlementWindowsAreUsable()`, `loadProviderCatalogue()` | ✅ Correct. Two small edges: rows show as retired while the provider list loads, and upcoming windows aren't counted |
| `f91ce2c` | The pre-save warning and the banner compare effective periods; Close names an upcoming window's date | `inForceWindowsByMethod()`, `effectivePeriodsOverlap` in `assertSettlementWindowsDoNotOverlap()` | ⚠️ The test matches yours, and future-dated conflicts now warn. But an overlap that has already ended still counts, so after one of two clashing windows is closed the banner keeps warning for good (D35) |
| `cdb3dcb` | D29 part 1 (real passwords), part 3 (Create Merchant moved to SUPER_ADMIN/ADMIN), and D36 (self-service forms against a mock) | `CreateAgentDto`/`CreateMerchantDto`, `MERCHANT_REGISTRAR_ROLES`, `registerMerchant`, the user module, `EmailUniqueValidator` | ✅ Part 1. ⚠️ Part 3 and D36 are ahead of the backend: an ADMIN's Create Merchant answers 403, and the self-service forms answer 404 |

**Checked against the code: three corrections to the 2026-11-24 block below.**
- **D29 part 3, who is in `MERCHANT_REGISTRAR_ROLES`.** The block asks you to add `ROLE.ADMIN`. But its decision is that agents no longer register merchants, and with `[AGENT, ADMIN]` an agent can still do it through the API.
  - If the decision stands, the list should be `[ROLE.ADMIN]`. SUPER_ADMIN passes either way.
  - Either way, `registrarIsAgent` keeps working for existing agent tokens. The comment above it ("Merchants are onboarded by their agent…") would then be historical.
  - `agentinternal@pg.id` is no longer needed for registration.
- **D36, a wrong current password must not be a 401.** The frontend's ky hook (`src/utils/ky/hooks.ts`) sends every 401 to the login page.
  - A 401 there would log a user out for mistyping their old password.
  - Use the existing `ApiError.validationFailed({ currentPassword: '…' })` instead: a 422 the hook already shows as a toast.
  - The frontend will update its mock to exercise that path, which it doesn't today.
- **D36, two details of the profile and password routes:**
  - **`@EmailUnique()` can't be reused as-is.** `EmailUniqueValidator.validate()` passes only when no user has the email at all, with no way to exclude one. The form always sends `email`, unchanged or not, so a name-only save would answer "email is already registered". The update needs a check that ignores the caller's own row.
  - **Min 8 is below what SUPER_ADMIN is held to.** That is the registration minimum. `ResetPasswordDto` is `@MinLength(16)`, and `named-principals.md` §5.2 requires 16 in production for the named principals. A self-service change at 8 would let `superadmin@pg.id` drop below that. Use 16, at least for SUPER_ADMIN.
  - Not an issue: the JWT carries `userId`, `profileId` and `role`, not the email, so an email change doesn't touch the session.

**Frontend, two items ahead of the backend — decided: ship as-is, not hidden again.** Both stay visible; the two backend pieces below are what's needed to make them work for real, and until then each answers its own error as a normal toast, not a silent break:
- Create Merchant for ADMIN (403 until `MERCHANT_REGISTRAR_ROLES` changes — row 5, D29 part 3);
- the self-service forms (404 until rows 65–66 exist — §2.9, D36).

> *2026-11-30: the first is fixed. `MERCHANT_REGISTRAR_ROLES` is `[SUPER_ADMIN, ADMIN]`, with AGENT dropped as this block suggested. See the 2026-11-30 block. The second still waits on rows 65–66.*

**For you, small, noticed in passing (outside `apps/dashboard`):**
- **`PROVIDER_CALLBACK_USER_ID` maps both `SBI` and `NOBU` to `SYSTEM_05`.** Its own comment says the map is total so that each new upstream gets a principal of its own. `RESERVED_01` (id 6) is free, and audit columns would otherwise not tell SBI callbacks from NOBU ones.
- **`NobuQrisAuthService.resolveToken()` caches Nobu's token under `providerName: ProviderNameEnum.SBI`**, with context `NOBU_TOKEN_CONTEXT`. It looks like a copy slip; it only stays harmless while SBI caches nothing under the same context.
- **`docs/upstream/sbi.md` §6 still lists "No SBI branch in `DisbursementService.route()`".** The branch exists since `7bd58d8`.
- **The dev seed now activates SBI and NOBU automatically.** `DEV_PROVIDERS` is derived from the enum, so both appear in every dev provider dropdown, with no base fees.
- **A provider-list endpoint** would end the frontend's hand copy of `ProviderNameEnum`. This is the first time it drifted (D35 item 5).

**Re-checked, unchanged:**
- D21 (withdrawal create/approve), D31's and D33's questions, and D34's backend half.
- The dev seed's `MOTIONPAY`/`QRIS`/`TOPUP` base fee.
- `settlement-policy.dto.ts:248`'s `"immediately on capture"`.

---
