## Update — 2026-11-20 post-push comparison (frontend side)

This pass compares frontend `e8fc4da` (3 commits past `6bc1bb9`) against backend `9ea132f`.
- The backend is unchanged since the 2026-11-19 pass: there is no new commit on `dev`, and `docs/batch/*` is unchanged.
- Read in source for this pass:
  - `super-admin.controller.ts`, `super-admin.service.ts` and their five DTO files;
  - `roles.guard.ts` and `auth.constant.ts`;
  - `enqueuer.service.ts`;
  - config migration `20261105200000` and `config-dev.seed.ts`.

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `d35773d` | D34's frontend half: the overtake warning (tab and modal), a purchase-only method dropdown, and the `INSTANT` hint | `EnqueuerService.runsFor` | ✅ Correct. It warns exactly for a current or upcoming non-`FOLLOW_UPSTREAM` `'*'` row beside a method row. D34 is now open on the backend side only |
| `ea57c4e` | `ADMIN` added as a fourth frontend role, with the same access as `SUPER_ADMIN` | `RolesGuard`, `AGENT_ADMIN_ROLES`, `MERCHANT_TERMS_ROLES`, `MERCHANT_REGISTRAR_ROLES` | ✅ Matches. Every route opened to ADMIN is either un-gated or lists ADMIN. Create-merchant stays AGENT-only, and `super-admin/*` stays SUPER_ADMIN-only. Closes the known gap in the 2026-11-16 block and row 6's residual gap |
| `e8fc4da` | The five §2.7 screens (reset password, register admin, providers, base fees, settlement windows), plus the old Provider menu narrowed to `ADMIN` | `SuperAdminService` and the five DTOs | ⚠️ Every call matches its contract, but three screens can't do a production go-live → **D35** (frontend). Settles **D25** |

**New: D35 (frontend only).** The screens were tested against a mock that mirrors the dev seed, so the production starting state never showed up:
- **Providers:**
  - The screen can retire and re-activate listed rows, but nothing POSTs a name that was never configured, and production `config.Provider` holds `INTERNAL` alone.
  - So row 58's step, "required before any base fee or settlement window can be created for that partner in production", can't be done from the UI.
- **Base fees:**
  - The screen edits existing rows only, and production has none (D25: "the endpoints above are how real rates get in").
  - Separately, any save of a soft-deleted row restores it (the update writes `deletedAt: null`), and the screen doesn't say so.
- **Settlement windows**, four small fixes:
  - the label is upper-cased by CSS only;
  - Correct omits `timezone`, so the update resets it to `SETTLEMENT_TIMEZONE`;
  - there is no pre-save warning for a second in-force window (row 61 asks for one);
  - Close on a purchase method's only window says nothing about `FOLLOW_UPSTREAM` stopping there.

Full write-up: D35.

**D25 settled.** Its one caller-side change was to send `isActive` as a JSON boolean and surface the 422s. The base-fee screen does both: it sends `isActive: row.isActive`, and the ky error hook joins the `[i].field` messages into one toast.

**For you, small, no frontend impact:**
- `MerchantSettlementPolicyDto` (`modules/config-merchant/dto/settlement-policy.dto.ts:248`) still derives `releases` as `"immediately on capture"` for `INSTANT`.
  - `INSTANT` is a ten-minute slot (`INSTANT_SLOT_MINUTES = 10`).
  - The frontend tab shows its own hint rather than this string, but a merchant-facing read (the D33 question) would show it.
- `ProviderDto`'s doc comment (`super-admin/dto/provider.dto.ts`) says `BaseFeeDto` "omits both `isActive` and `deletedAt`". It has carried both since `1f8fda1`.
- Not a defect, but worth knowing for D26/D27: retiring a provider leaves its settlement windows in force, because `inForceWindowsByMethod` has no provider filter.
  - So a retired partner's window keeps driving `FOLLOW_UPSTREAM` on its method.
  - A replacement partner's window on the same method then makes two in force.

**Re-checked, unchanged:** D29 part 1 (the hardcoded password); D21 (withdrawal create/approve); D31's and D33's questions; D34's backend half.

> *2026-11-23: D35's three gaps were fixed the same day (`1b0b039`, `4b60f52`), and two small follow-ups remain. See the 2026-11-23 block.*

---
