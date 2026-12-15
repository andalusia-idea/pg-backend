# Hand-off to pg-backend: `fee/config` is an admin read now (B30, Open decision 26)

2026-12-08, from the dashboard frontend. Not committed on your side — this is the message, not a patch.

## The frontend's half is done

The merchant config page no longer asks for `GET fee/config` unless the caller is SUPER_ADMIN or ADMIN.

- `src/pages/config/config-merchant/config-merchant-provider/index.tsx` — the query is `useProviders({ options: { enabled: isAdmin } })`. Before, `useProviders()` was called unconditionally, which is the line your `BASE_FEE_READ_ROLES` comment and Open decision 26 both point at.
- The route's only other caller is the read-only Provider list (`src/pages/provider/index.tsx`), whose route is `roles: ["ADMIN"]`, so no MERCHANT or AGENT reaches it. Nothing else in the frontend calls `getBaseFee()`.
- A merchant loses nothing: `GET merchant/:merchantId/config` already returns every active base fee, configured for that merchant or not, so the fallback this call fed only ever fired before that answer arrived or when it was refused.
- Checked, not assumed: a Playwright spec signs in as a merchant, opens the page and asserts **zero** requests to `fee/config` (and that an admin's page still makes one, so the count means something). Reverting the one-line gate makes it fail.
- Our mock already refuses the route to MERCHANT and AGENT with your exact message, `Role 'X' is not permitted to access this resource`. That is deliberately ahead of your constant: dev is the stricter side, so a frontend regression fails locally instead of passing locally and 403ing in production.

## What you can drop

`BASE_FEE_READ_ROLES` no longer needs MERCHANT.

| File | What |
|---|---|
| `apps/dashboard/src/auth/auth.constant.ts:141` | Remove `ROLE.MERCHANT`. The doc comment above it explains why MERCHANT is there and says to drop it "once the frontend loads the list for admins only" — that is now true, so the whole paragraph goes with it. |
| `apps/dashboard/src/modules/config-fee/config-fee.controller.ts:19` | `/** See BASE_FEE_READ_ROLES for why MERCHANT is still on this list. */` has nothing left to explain. |
| `apps/uat-local/test/base-fee.spec.ts:267–276` | The comment in `it('is super admin only')` says `fee/config` "is open to SUPER_ADMIN, ADMIN and MERCHANT (BASE_FEE_READ_ROLES)". That becomes wrong. **Nothing fails** — the `it` only asserts the agent refusal — so please also add the merchant case: `feeConfigFindAll` is today called with `superAdmin` and `agentInternal` only, so there is no MERCHANT assertion on this route anywhere in UAT. |
| `docs/engine/new-task-backend.md:65`, `:234`, `:257`, `:1115` and `docs/engine/dashboard-migration.md:29` | All five describe the temporary state ("changed, temporary", "waits on the merchant config page", "One follow-up left"). |

## One wording fix while you are in those docs

Four of those lines call this "the frontend's T5". It is not, and was not: it was **T1** in our To-do list until today, and finishing it renumbered the list, so T5 came to mean "Withdrawal form: say that fees go on top" — and on 2026-12-15 the list renumbered again, moving even that to T4. A number into a renumbered list quietly comes to mean a different task — we hit this twice and now have a script (`scripts/check-task-references.mjs`) that fails the build on it. Suggest naming it by description instead: *"the merchant config page loading `fee/config` for admins only (frontend, done 2026-12-08)"*.

## The half that is still open, and is yours

**Closing `fee/config` to MERCHANT does not stop a merchant reading every provider's base cost.** Our reviewer caught this and it checks out in your code:

- `GET merchant/:merchantId/config` is `@Roles(...DASHBOARD_ROLES)` + `assertCanReadMerchant` (`config-merchant.controller.ts:50`).
- `findAllConfigByMerchantId` (`config-merchant.service.ts:63`) returns a full `BaseFeeDto` per **every active base fee**, and that DTO carries `feeProviderFixed` and `feeProviderPercentage` (`config-fee/dto/base-fee.dto.ts:58–64`).
- So a MERCHANT reading its own record gets every provider's base cost — **and so does an AGENT, for any merchant it holds a share in** (`visibleMerchantIds`, `caller-scope.service.ts:135`).

The agent case is live, not theoretical: our `/merchant` route is open to AGENT and the Merchant Detail page calls this same route (`src/pages/merchant/merchant-detail/index.tsx:38`). Nothing is on screen for either role — the Config Provider tab hides both columns from a non-admin and Merchant Detail never shows them — but the numbers are in the response body.

Your own UAT states the intent we are falling short of. `base-fee.spec.ts:272` refuses an agent on `fee/config` because *"an agent must not see the provider rates behind the fees it earns a share of"*. `merchant/:merchantId/config` hands it exactly those rates.

**Open question for you:** omit or null `feeProviderFixed` and `feeProviderPercentage` for a caller who is not SUPER_ADMIN or ADMIN on that route? A query filter cannot do it — `BaseFeeDto`'s own class doc tabulates how each endpoint's filter changes what `isActive` and `deletedAt` can hold, but this is the one field group whose audience depends on the caller's role rather than on the rows selected. It is the same decision as B30 and Open decision 26, one route further on.

We have it as **W19** in `new-task.md`, under Waiting, with no frontend work attached: we already hide the columns and read neither field as a non-admin, so whenever you drop them nothing on our side changes.

---
