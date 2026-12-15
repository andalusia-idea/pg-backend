## P0 — before production

### B1. Scope every read and write to the caller

> **✅ Done 2026-11-30.**
>
> - **What was built:** `CallerScopeService` (`apps/dashboard/src/auth/scope/caller-scope.service.ts`), provided by the global `AuthModule`.
>   - Controllers call it and pass the result to their services, which stay unaware of the caller.
>   - Lists take a narrowed id array, applied even when empty.
>   - Single records get a 403 for anyone else's id, whether or not the id exists.
> - **Tests:** `caller-scope.service.spec.ts` (19 tests) covers each role, the 403s, an agent with no merchants (an empty list, not everything), and withdrawals including the agent itself.
> - **Differences from the plan below:**
>   - `GET merchant-detail` and `merchant-detail/dropdown` became admin-only (B2) instead of agent-scoped. The frontend only calls them for admins; an agent's merchant list comes from `agent/:agentId/merchants`.
>   - `GET merchant/:merchantId/config` is also readable by an AGENT for its own merchants, because the merchant detail page loads it for every role.
>   - `GET agent-detail/dropdown` is scoped too: a MERCHANT gets the agents holding a share in it, and an AGENT gets itself and its co-shareholders.
>   - The create routes (`POST transactions/topup`, `/withdraw`) came later, with B4 and B6 (2026-11-30). Both take the holder from the token, as the table says, and ignore the body's `userId`.

- **Why:** the frontend picks a merchant's or agent's own data by sending their id. Examples:
  - `balance/merchant/${userProfile.userId}` on Home;
  - an agent's own merchants from `agent/${userId}/merchants`, then the chosen `merchantId` as a list filter (`src/pages/transaction/purchase/index.tsx`).

  The backend trusts whatever arrives. Any logged-in MERCHANT or AGENT can read another merchant's transactions, balance, detail and fee config by changing one number. No service under `apps/dashboard/src/modules` reads the caller except `user` and `merchant-signature`.
- **Today:**
  - `FilterTransactionDto.merchantId` is optional, so a MERCHANT token with no filter gets every merchant's rows.
  - `balance/merchant/:merchantId` and `balance/agent/:agentId` read the id from the path only.
- **Build:** one shared helper that resolves the caller's scope from `AuthInfoDto` (`userId`, `role`), applied in every service below.
  - **SUPER_ADMIN, ADMIN:** everything; filters as sent.
  - **MERCHANT:** force `merchantId = userId` on lists. Answer 403 when a path id is not their own. Withdrawals key on `userId`, so the same rule applies there.
  - **AGENT:** only merchants that have an `AgentShareholder` row for this agent, plus the agent's own rows. That covers its own balance and its own withdrawals, which key on `userId` + role. A `merchantId` filter outside that set is a 403. An absent filter means "all of mine", not "all".

| Endpoint | MERCHANT | AGENT |
|---|---|---|
| `GET transactions/purchase`, `/topup`, `/disbursement` | own `merchantId` only | own merchants only |
| `GET transactions/withdraw` | own `userId` only | own merchants and own `userId` |
| `GET settlement/settled`, `/unsettled` | — (admin screen, see B2) | — |
| `GET balance/merchant/:merchantId` | own id only | own merchants only |
| `GET balance/agent/:agentId` | — | own id only |
| `GET merchant-detail`, `/dropdown` | — | own merchants only |
| `GET merchant-detail/:userId` | own id only | own merchants only |
| `GET agent-detail/:userId`, `agent/:agentId/merchants` | — | own id only |
| `GET merchant/:merchantId/config` | own id only, read | — |
| `POST transactions/topup`, `/withdraw` (B4, B6) | holder from the token, not the body's `userId` | holder from the token |

- **Done when:** for each row, a test calls the route with another holder's id and gets a 403, or an empty scoped list for an absent filter. The frontend needs no change.
- **Refs:** D3, D9 (`dashboard-migration.md` §5).

### B2. Put `@Roles()` on every dashboard route

> **✅ Done 2026-11-30.**
>
> - **What was built:** every route in `apps/dashboard` carries a `@Roles()` list, on the handler or its controller. The lists are nine purpose-named constants in `auth/auth.constant.ts`, plus `MERCHANT_REGISTRAR_ROLES` (B3). B4 and B6 added `TOPUP_REQUESTER_ROLES` and `WITHDRAW_REQUESTER_ROLES`.
> - **Tests:** `auth/roles-coverage.spec.ts` loads every controller and fails on any route without a list. Only `AuthController`, `AppController` and `HealthController` are exempt.
> - **Each list was checked against what the frontend calls for each role** (frontend `9d15eaf`). The table below is what is enforced; it differs from the original proposal in four places, marked **(changed)**.
> - **One follow-up left:** `fee/config` keeps MERCHANT until the frontend's merchant config page loads it for admins only. See B30.

- **Why:** `RolesGuard` is registered (`apps/dashboard/src/app/app.module.ts:86`), but most routes carry only `@CheckPolicies()`, which nothing reads. So any logged-in user can:
  - approve or reject transactions;
  - change merchant fees and shareholders;
  - update any agent or merchant detail;
  - read the INTERNAL profit aggregate;
  - call `settlement/settle`.

  The frontend hides these from the wrong roles, which is not protection.
- **Build:** add `@Roles()` per the table below, which follows what the frontend shows each role. Use or extend the named role lists in `auth/auth.constant.ts` instead of inline arrays. `MERCHANT_TERMS_ROLES` is a good model: it is named separately so widening one list doesn't widen another.

| Route(s) | Roles enforced (list) |
|---|---|
| `agent-detail`, `agent-detail/update/:userId` | SUPER_ADMIN, ADMIN (`AGENT_ADMIN_ROLES`) |
| `agent-detail/dropdown` | all four, scoped (`DASHBOARD_ROLES`) **(changed:** the merchant detail and config pages name shareholders from it for every role) |
| `agent-detail/:userId`, `agent/:agentId/merchants`, `balance/agent/:agentId` | SUPER_ADMIN, ADMIN, AGENT, scoped (`AGENT_READ_ROLES`) |
| `merchant-detail`, `merchant-detail/dropdown` | SUPER_ADMIN, ADMIN (`MERCHANT_ADMIN_ROLES`) **(changed:** the frontend only calls them for admins) |
| `merchant-detail/:userId`, `balance/merchant/:merchantId` | all four, scoped (`DASHBOARD_ROLES`) |
| `merchant-detail/update/:userId` (`merchant/:merchantId/interval` removed in B30) | SUPER_ADMIN, ADMIN (`MERCHANT_ADMIN_ROLES`) |
| `merchant-signature/*` | MERCHANT (`MERCHANT_INTEGRATION_ROLES`) |
| `merchant/:merchantId/config` | all four, scoped, read (`DASHBOARD_ROLES`) **(changed:** an AGENT's merchant detail page loads it too) |
| `merchant/:merchantId/provider`, `/agent-shareholder`, `/settlement-policy` | SUPER_ADMIN, ADMIN (`MERCHANT_TERMS_ROLES`) |
| `fee/config` | SUPER_ADMIN, ADMIN, MERCHANT (`BASE_FEE_READ_ROLES`) **(changed, temporary:** kept for the merchant config page, which stopped loading it for every role on 2026-12-08, so MERCHANT can go; see B30) |
| `balance/aggregate/internal`, `/merchant`, `/agent` | SUPER_ADMIN, ADMIN (`BALANCE_AGGREGATE_ROLES`) |
| `balance/adjustment`, POST and GET (B12) | SUPER_ADMIN, ADMIN (`BALANCE_ADJUSTMENT_ROLES`, named apart so widening the readers of totals never widens who may change them) |
| `transactions/*` list routes | all four, scoped (`DASHBOARD_ROLES`) |
| `transactions/*/refresh-status`, `/notify-merchant`, `/resend-callback` (B9), `transactions/disbursement/resolve` and `/stuck` (B10), `transactions/topup/approve`, `/reject`, `transactions/withdraw/approve`, `/reject`, `settlement/*`, including `settle` (B8) and `runs`, `runs/stuck` and `runs/:runId/batches` (B18) | SUPER_ADMIN, ADMIN (`TRANSACTION_OPERATOR_ROLES`). Top-up approve and reject since B5. `resend-callback` and `settle` were removed on 2026-12-01 and restored on 2026-12-03 |
| `transactions/topup` (create, B4) | MERCHANT (`TOPUP_REQUESTER_ROLES`), holder from the token. Decided with B4: no agent top-ups, and no admin creating one on a merchant's behalf |
| `transactions/withdraw` (create, B6) | MERCHANT, AGENT (`WITHDRAW_REQUESTER_ROLES`), holder from the token. No admin creating one on someone's behalf |
| `common/div`, `permissions`, `permissions/:id`, `permissions/me` (B17), `user/profile` (GET, and PATCH since B11), `user/change-password` (B11) | all four (`DASHBOARD_ROLES`; keeps machine principals out). See B17 for `permissions` |
| `auth-info` | none, exempt: any signed-in caller, echoing its own token |

- **Done when:** each route has a role gate, and a test shows a wrong-role token gets 403.
- **Refs:** D3 and D9, both brought up to date on 2026-11-30.

### B3. Fix `MERCHANT_REGISTRAR_ROLES`

> **✅ Done 2026-11-30.** Decided: agents can no longer register merchants.
>
> - **The role list:** `MERCHANT_REGISTRAR_ROLES` is `[ROLE.SUPER_ADMIN, ROLE.ADMIN]`. An AGENT gets a 403.
> - **The service:** `registerMerchant` lost its `registrarIsAgent` branch and its `authInfo` parameter. No registrar can be an agent now, so no 0% `AgentShareholder` row is written; an admin adds shareholders on the shareholder tab. Merchants an agent registered earlier keep their row. The stale `RolesGuard` comment about that branch is gone too.
> - **UAT harness:** `apps/uat-local` registered merchants, posted fees and shareholders, and read config as `agentinternal`. Those calls now use the super admin. `05.merchant-fee` now asserts there is no extra shareholder row, and `base-fee.spec.ts` now expects an AGENT to get a 403 from `fee/config`. The suites compile but weren't run: they need the local stack.

- **Why:**
  - The frontend moved Create Merchant from AGENT to SUPER_ADMIN/ADMIN (`cdb3dcb`).
  - `POST user/admin/register-merchant` is `@Roles(...MERCHANT_REGISTRAR_ROLES)`, and that list is `[ROLE.AGENT]` (`auth/auth.constant.ts:19`).
  - SUPER_ADMIN passes as `RolesGuard`'s wildcard; ADMIN gets a 403.
- **Build:**
  - Add `ROLE.ADMIN`.
  - **Decide whether `ROLE.AGENT` stays.** The frontend's decision is that agents no longer register merchants. If so, the list is `[ROLE.ADMIN]`; otherwise an agent can still register through the API.
- **Already right:** `registerMerchant` only adds the 0% `AgentShareholder` when the caller has a `config.Agent` row, so an ADMIN-registered merchant gets none, the same as a SUPER_ADMIN-registered one.
- **If AGENT is dropped:**
  - The comment above `registrarIsAgent` ("Merchants are onboarded by their agent…") becomes historical.
  - `agentinternal@pg.id` is no longer needed for registration.
- **Done when:** an ADMIN token registers a merchant, and an AGENT token gets the answer you decided on.
- **Refs:** D29 part 3, row 5.

### B32. Harden login and sessions

**Added 2026-12-06,** from the frontend's security check of the login path (`PG-Dashboard` `new-task.md`, What changed; `dashboard-migration.md` D37).

**Already sound, nothing to do:**
- **No SQL injection:** `validateUser` reads the user with Prisma, which binds values as parameters. The only raw SQL is Terminus's fixed `SELECT 1`.
- **No query-operator injection:** `passport-local`'s `lookup` returns `null` for an object or array, so `{"email": {"contains": "a"}}` is a 400 "Missing credentials" before Prisma sees it.
- **Passwords:** argon2 hashes and verifies; any character and any length up to the 100 KB body limit is safe.
- **Answers:** a wrong email and a wrong password get the same "Invalid email or password"; unknown errors answer a generic 500; the provisioning password is compared with `secretEquals`; request bodies are never logged, and production redacts `authorization`.

**Build, in order of risk:**
1. **Throttle login per account and per IP.**
   - **Today:** the only limit is the ingress's `limit-rps: 20` per IP (`throttler.md` §2). One IP can try about 72,000 passwords an hour, a botnet far more, and there is no per-account limit or lockout.
   - **It also costs CPU:** every attempt on a real email runs argon2, so a login flood slows the whole app.
   - **Build:** `@nestjs/throttler` on `POST login`, as `throttler.md` §3 recommends for `apps/dashboard`: a small budget per email (e.g. 5 a minute) and a larger one per IP, kept in Redis so every pod shares it, answering 429 with `Retry-After`. The email key must not reveal whether the account exists.
2. **Make tokens revocable.**
   - **Today:** a token lives 12 hours (`JWT_ACCESS_TOKEN_EXPIRE`), and `JwtStrategy.validate` returns the payload without reading the user. A soft-deleted account, a password changed by its owner or reset by Super Admin, and a logout all leave the token working until it expires. `user-profile.service.ts` already notes "the JWT carries no password version to revoke them by".
   - **Decide** (Open decisions question 11): a `tokenVersion` (or `passwordChangedAt`) on `User`, signed into the token and compared on each request, bumped on password change, reset and delete; or a Redis deny-list keyed by the token's `jti`. The first also gives a "sign out everywhere".
   - **Then:** a `POST logout` that revokes, for the frontend to call.
3. **Answer an unknown email in the same time as a wrong password.**
   - **Today:** `validateUser` returns `null` at once when no user matches, and runs argon2 (tens of milliseconds) when one does. Timing tells which emails have accounts.
   - **Build:** verify the password against a fixed dummy argon2 hash when the user is missing, and discard the result.
4. **Read credentials from the body only.** `passport-local` falls back to `req.query` (`lookup(req.query, ...)`), and `pino-http` logs `req.url`, so a password sent in the query string lands in the logs. Wrap `LocalStrategy` to read `req.body` only (`passReqToCallback`), and refuse a non-string `email` or `password` with a 400 rather than letting Prisma throw a 500. This also makes D7's `LoginDto` true in practice.
5. **Turn Swagger off in production, or put it behind auth.** `/swag-rwz` publishes every route and DTO, the production server addresses included.
6. **Make `GET permissions` and `/:id` admin-only** (B17's second half, D8). The frontend calls `permissions/me` since 2026-12-04, and a re-check at frontend `f31f0d4` on 2026-12-06 found nothing calling the other two, so it can be done now.

- **The frontend's share:** ✅ done 2026-12-06 (`47f989f`), the same day this task was written. Every response carries a Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a Referrer-Policy and HSTS, from `nginx-security-headers.conf`, checked against real nginx serving a build. The token sits in `localStorage`, so that CSP is its guard against XSS until (2) lands. **When (2) adds `POST logout`, it calls it** — the frontend tracks that as W18, and it is the only thing it still owes on B32.
- **Done when:** the sixth wrong password for one email within a minute answers 429; a token stops working after its owner's password changes or the account is deleted; an unknown email and a wrong password take the same time; `POST login?email=…&password=…` with no body is a 400; `/swag-rwz` is not reachable in production; a MERCHANT token gets a 403 from `GET permissions`.
- **Refs:** D37, D7, D8, B17, `throttler.md`.

---
