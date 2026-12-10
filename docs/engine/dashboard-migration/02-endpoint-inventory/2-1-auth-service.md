### 2.1 From auth-service → `modules/`

Two more columns since the last pass: **Issue & Responsible** (populated only where Status isn't a clean ✅ — states what's wrong and whether Frontend, Backend, or Both own the fix) and **Request Body / Requirement** (populated only for not-yet-built or mis-shaped endpoints — the request shape and behavior the backend needs to implement).

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 1 | POST | `login` | `auth` | `postLogin` | Public | ✅ Matches | — | — |
| 2 | GET | `permissions` | `permissions` | `getPermissionByAuthInfo`, `fetchPermissionAll` | Any authenticated (see D8) | ✅ Matches | **2026-12-03:** `GET permissions/me` exists (B17), the caller's own role's rows. **Frontend:** point `getPermissionByAuthInfo()` at it. This route becomes admin-only once that is done (D8) | — |
| 3 | GET | `permissions/:id` | `permissions` | `fetchPermissionById` | Any authenticated | ✅ Matches | — | — |
| 4 | GET | `user/profile` | `users` | `getUserProfile` | Any authenticated (own profile) | ✅ Matches. Since `4d1a0f8` (2026-11-13) the `agent` and `merchant` blocks also carry `bankCode` | None for the GET itself. **Updated 2026-11-24:** the edit-profile and change-password UI that used to hide behind "no such route exists" is live again, against the frontend's own mock - see rows 65-66 (new) | — |
| 5 | POST | `user/admin/register-merchant` | `users` | `createMerchant` | Backend `@Roles`: `MERCHANT_REGISTRAR_ROLES` = `SUPER_ADMIN`, `ADMIN` (2026-11-30; AGENT removed). Frontend route `/acc-management/create-merchant` grants the same two | ✅ **Fixed 2026-11-30** — frontend sends a real password (D29 part 1) and gates the route to `SUPER_ADMIN`/`ADMIN`; the backend now admits exactly those two | None. An AGENT gets a 403. No `AgentShareholder` row is written at registration any more; an admin adds shareholders on the merchant's shareholder tab. New merchants still receive the default `FOLLOW_UPSTREAM` policy (D24) | — (body unchanged; `password` is now a real value, not a hardcoded string) |
| 6 | POST | `user/admin/register-agent` | `users` | `createAgent` | Backend `@Roles`: `SUPER_ADMIN`, `ADMIN` (`AGENT_ADMIN_ROLES`). Frontend route `/acc-management/create-agent` grants `SUPER_ADMIN` and, since `ea57c4e` (2026-11-19), `ADMIN` | ⚠️ **Updated 2026-11-10** — `@Roles(SUPER_ADMIN, ADMIN)` is **enforced** (2026-11-09); `bankCode` fixed the same day (`c4a0629`). **D29 part 1 closed 2026-11-24:** the hardcoded password is gone too | **None.** `createAgent()` now sends a real password - typed by the admin or generated client-side (D29, closed). `bankCode` was fixed 2026-11-10. The `ADMIN`-role gap was closed 2026-11-19 (`ea57c4e`) | — (body is `CreateAgentDto`, already correct — no backend change needed) |
| 7 | GET | `agent-detail` | `agent-detail` | `getAgentList` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 8 | GET | `agent-detail/dropdown` | `agent-detail` | `getDropdownAgent` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 9 | GET | `agent-detail/:userId` | `agent-detail` | `getAgentById` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 10 | PATCH | `agent-detail/update/:userId` | `agent-detail` | `patchAgent` | `SUPER_ADMIN` | ✅ Matches | — | — |
| 11 | GET | `merchant-detail` (page/size/businessName) | `merchant-detail` | `getMerchantList` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 12 | GET | `merchant-detail/dropdown` | `merchant-detail` | `getDropdownMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 13 | GET | `merchant-detail/:userId` | `merchant-detail` | `getMerchantById` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 14 | PATCH | `merchant-detail/update/:userId` | `merchant-detail` | `patchMerchant` | `SUPER_ADMIN`, `AGENT`, `MERCHANT` | ✅ Matches | — | — |
| 15 | GET | `merchant-signature/generate-secret-key` | `merchant-signature` | `generateSecretKey` | `MERCHANT` (own record only — see note below) | ✅ Matches (fixed 2026-08-26 — see note below) | — | — |
| 16 | POST | `merchant-signature/register-webhook-url` | `merchant-signature` | `registerWebhookUrl` | `MERCHANT` (own record only) | ✅ Matches (fixed 2026-08-26) | — | — |
| 39 | GET | `merchant-signature/status` | *(none)* | `getMerchantSignatureStatus` | `MERCHANT` (own record only) | ✅ Matches (implemented 2026-08-26 — see note below) | — | — |
| 53 | PUT | `merchant-signature/allowed-ips` | *(none)* | `updateAllowedIps` | `MERCHANT` (own record only) | ✅ Matches (frontend caller added 2026-08-28 — see note below) | — | — |

> **Rows 15, 16, 39 — merchant-signature, fixed 2026-08-26.** As of the 2026-08-25 pass, the frontend called `generate-secret-key` and `register-webhook-url` with a `:merchantUserId` path segment the ported (id-less) backend controller didn't accept, and `getMerchantSignatureStatus` didn't exist on the backend under any path. **The frontend fixed its side** (commit `b9475b4`, "refactor: remove merchantUserId"): `merchant-signature.api.ts` now calls all three with no path param at all — `generate-secret-key`, `register-webhook-url`, and `status` (was `:merchantUserId/status`) — matching the backend's "acts on the caller's own record via the bearer token" design exactly, not just patched to the same URL shape.
>
> The reason this is *correct* rather than a workaround: the calling component, `MerchantApiIntegration` (`src/pages/merchant/components/merchant-detail-api-integrate.tsx`), no longer takes a `merchantUserId` prop either, and its own doc comment now states it's "only ever rendered for a MERCHANT-role session viewing their own detail page." Confirmed against the caller — `merchant-detail/index.tsx` renders the "Api Integrasi" tab containing this component only inside `...(isMerchant ? [...] : [])`, where `isMerchant = hasAccessByRoles([AccessControlRoles.merchant])` checks the *signed-in user's own* role, not the role of the merchant record being viewed. So the `SUPER_ADMIN`/`AGENT`-views-another-merchant's-signature scenario this doc previously worried about doesn't exist in the UI — that tab simply isn't shown to those roles — which is why the Role column above is `MERCHANT` only, not the three-role set every other merchant-detail-page row carries.
>
> Rows 15 and 16 are clean ✅ matches. Row 39's `GET status` route landed 2026-08-26 (`MerchantSignatureController.status()`, backed by `MerchantSignatureService.status()`) — a genuine implementation, not a stub: it's a plain read of the caller's own `MerchantSignature` row (`secretKeyRotatedAt` mapped onto the wire field `secretKeyGeneratedAt`, plus `payinUrl`/`payoutUrl`), no money or write path involved, so there was nothing left to "review later" about it.

> ### 🆕 Row 53 — `PUT merchant-signature/allowed-ips`, added 2026-08-28
>
> **This is the first endpoint here that the frontend does not yet call.** Everything else in this inventory was reverse-engineered from existing frontend calls; this one went backend-first, so the UI has to be built for it. Flagged prominently for that reason.
>
> **What it does.** Opt-in IP allowlisting for the merchant Public API (`api.manapay.id`, *not* the dashboard). A merchant lists the addresses their server calls from, and a request carrying a valid signature from anywhere else is rejected — so a leaked secret key stops being sufficient on its own.
>
> **`GET merchant-signature/status` (row 39) gained a field** to back the same screen without a second call:
>
> ```ts
> {
>   secretKeyGeneratedAt: string | null,
>   payinUrl: string | null,
>   payoutUrl: string | null,
>   allowedIps: string[],          // ← new, [] means unrestricted
> }
> ```
>
> **Request shape** — a full replace, not add/remove:
>
> ```ts
> PUT /merchant-signature/allowed-ips
> { "allowedIps": ["203.0.113.5", "198.51.100.0/24"] }   // max 20 entries
> ```
>
> Bare IPv4/IPv6 addresses or CIDR ranges. A malformed entry is a 422 naming the offending value. **An empty array removes the restriction entirely** and must stay offerable in the UI — it is the only way back for a merchant who has locked themselves out.
>
> Note the verb is **`PUT`**, unlike `register-webhook-url`'s `POST`. It replaces a collection wholesale, so `PUT` is the accurate verb; the older `POST` is a legacy carry-over, not a convention worth propagating. Returns the standard envelope with `ResponseStatus.UPDATED`.
>
> **Three things the UI should get right**, none of which the backend can enforce:
>
> 1. **This is the merchant's *server* egress IP, not their browser's.** The person configuring it is usually a developer on a laptop, while the API calls come from a production host. A field pre-filled with "your current IP" would be wrong far more often than right — which is also why the backend deliberately does *not* warn when the saved list excludes the caller's address. Static guidance beats a spurious warning here.
> 2. **Make the lockout consequence explicit.** Saving a wrong list does not break the dashboard — it is never IP-restricted — but it does break their live payment integration until corrected. Worth a confirmation step.
> 3. **Position it as optional.** Most merchants (toko kelontong, warung) are on dynamic consumer connections where pinning an address guarantees an outage. This is for merchants with stable hosting; the default of "unrestricted" is correct for everyone else, and the UI should not imply they are less secure for leaving it empty.
>
> **What a rejected request looks like** to the merchant, on the Public API (not this dashboard): `401` with `responseCode` `4010109`, message *"Request origin is not in this merchant IP allowlist"* — see [merchant-api-response-codes.md](../../merchant-api-response-codes.md).
>
> **Update (2026-08-28): frontend caller added, all three UI points addressed.** Commit `9d749a8` ("feat: add IP whitelist management to merchant API integration page") adds a card to `merchant-detail-api-integrate.tsx` alongside the existing webhook-configuration card: a text field + "Add" button builds up a list of tags (each removable via its `×`), and a "Confirm IP Whitelist" / "Update IP Whitelist" button (label switches on whether the caller already has a saved list) does the `PUT`, disabled whenever the draft matches what's already saved. Verified against every point this callout raised:
>
> - **Own-server-IP note** — the card's description and the new "IP Whitelist" section under the page's API docs both say outright this is the server's outbound IP, not the browser's, with no dynamic "your IP is X" prefill.
> - **Confirmation step** — saving opens a `Modal.confirm` spelling out that a wrong list breaks the live API integration, not the dashboard, before the request fires.
> - **Positioned as optional** — card title is "IP Whitelist (Optional)"; the docs say most merchants should leave it empty and don't imply reduced security for doing so.
> - **Empty stays offerable** — confirmed by driving it end-to-end (Playwright against the dev server): adding 2 entries → save → remove both → the button re-enables on the empty draft, the confirm dialog swaps to a "this removes all IP restrictions" message instead of the generic replace message, and the save round-trips to an empty `allowedIps` on refetch. This is the one hard requirement this callout called a "must," so it got the most scrutiny.
> - **Max 20 entries, full replace** — the frontend mirrors the backend's `MAX_ALLOWED_IPS = 20` bound client-side (blocks further "Add" clicks past it with a message) and always sends the entire draft array on save, never a partial add/remove.
>
> **One gap found doing this check, not specific to row 53 — fixed the same day.** A malformed entry's 422 (`ApiError.validationFailed`) puts the per-field message that actually names the offending value under `error.fields["allowedIps.N"]`, but the frontend's global `handleErrorResponse()` (`src/utils/ky/error-response.ts`) only ever read the top-level `message`/`errorMsg` — which for this error type was just the generic `"Request validation failed"`. **Fixed** (commit `b7578bf`, "fix: error handling show message fix"): `handleErrorResponse()` now checks `error.fields` first and, when present, joins every entry into one readable line (e.g. `"allowedIps.1: 203.0.113.zz is not a valid IP address or CIDR range"`) before falling back to the old prose message — and `ResponseErrorDto`/`ResponseDto.error` in `global.type.ts` were typed accordingly so `fields` is no longer read off an untyped blob. Confirmed by re-reading both files: this isn't scoped to row 53 either — the fix lives in the shared handler, so every class-validator 422 across the dashboard benefits, not just the IP allowlist.
