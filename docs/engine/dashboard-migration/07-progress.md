## 7. Progress

- [x] Frontend endpoint inventory (41 called, 38 in scope, mapped to legacy modules)
- [x] Migration plan + DTO conventions (this doc)
- [x] `shared/` foundation — `ResponseDto`, pagination, `ApiError` + exception filters (incl. Prisma), `ResponseInterceptor`, `CustomValidationPipe`, money/date decorators, `DtoHelper`
- [x] `auth/` foundation — `JwtConfig`, JWT + local strategies, `JwtAuthGuard`/`RolesGuard`, `@PublicApi`/`@Roles`/`@CurrentAuthInfo`, `POST /login`
- [x] Schema merge automated (`prisma:merge:dashboard`); Money/Percentage precision synced from the source schemas
- [x] `libs/date-time` removed, `DateHelper` moved into the dashboard
- [x] **`user`** — `GET user/profile`, `POST user/admin/register-merchant`, `POST user/admin/register-agent` (endpoints 4-6); since 2026-12-01 also `PATCH user/profile` and `POST user/change-password` (rows 65-66, B11)
- [x] **`permission`** — `GET permissions`, `GET permissions/:id` (endpoints 2-3); since 2026-12-03 also `GET permissions/me` (B17), which the frontend switched to on 2026-12-04, so the other two can turn admin-only (D8, B32 part 6)
- [x] **`agent-detail`** — list, dropdown, by-userId, update (endpoints 7-10)
- [x] **`merchant-detail`** — paginated list + filter, dropdown, by-userId, update (endpoints 11-14)
- [x] **`merchant-signature`** — secret rotation, webhook URL registration (endpoints 15-16)
- [x] **`config-common`** — `GET common/div` (endpoint 18)
- [x] **`config-agent`** — `GET agent/:agentId/merchants` (endpoint 17)
- [x] **`config-fee`** — `GET fee/config` (endpoint 19)
- [x] **`config-merchant`** — config, fee upsert, shareholder upsert (endpoints 21-23); the leftover interval route (endpoint 20) was removed on 2026-12-03 (B30)
- [x] **`balance`** — 3 aggregates + 2 per-holder (endpoints 24-28); since 2026-12-02 also `POST` and `GET balance/adjustment` (B12), whose screen the frontend built on 2026-12-06 and whose DTO it confirmed field by field the same day
- [x] **`purchase` / `topup` / `withdraw` / `disbursement`** — listings (endpoints 29, 30, 34, 36); since 2026-12-02 also `POST transactions/disbursement/resolve` and `GET transactions/disbursement/stuck` (B10), whose screen the frontend built on 2026-12-06 and whose DTO it confirmed the same day; since 2026-12-03 resend callback is real for purchases and payouts (rows 42, 45, B9)
- [x] **`settlement`** — settled / unsettled (endpoints 37-38); since 2026-12-03 also `GET settlement/runs`, `/runs/stuck` and `/runs/:runId/batches` (B18), whose screens the frontend built on 2026-12-06 and whose DTOs it confirmed field by field the same day, and `POST settlement/settle` (row 48, B8), which queues runs under each merchant's policy
- [x] **The 3 transaction write endpoints** (31, 32/33, 35): `POST transactions/topup`, `POST transactions/topup/{approve,reject}`, `POST transactions/withdraw`. Built 2026-11-30, together with real withdrawal approve and reject (rows 40, 41); `API` approval is left to B31

**38 of 38 endpoints ported** (2026-11-30). The write path is done, apart from withdrawal approval by `API` (B31) and the stubbed callback actions (rows 42–48). *2026-12-01: those are decided (B8, B9). Notify merchant is built (rows 44, 47), refresh status answers 422 until B10 (rows 43, 46), and settle and resend callback are removed (rows 42, 45, 48).* *2026-12-03: settle and resend callback are restored and built (rows 42, 45, 48). Only refresh status (rows 43, 46, B10) and `API` approval (B31) are left.*

### Why the 3 write endpoints were open (history: built 2026-11-30)

> **Built 2026-11-30.** Both blockers are gone:
> - **Fee calculation** is a dashboard-local splitter (`modules/transaction-shared/fee-split.ts`), reading fee config straight from the database. There is no TCP, per §1.
> - **The ledger** is `@app/balance`.
>
> The withdrawal fee direction asked about below is answered: fees go on top, and `netNominal` is reserved.

Two reasons — one structural, one blocking.

**Structural:** each pulls in a subsystem the dashboard doesn't have yet.

| Endpoint | Depends on |
|---|---|
| `POST transactions/topup` | **Fee calculation.** Legacy calls config-service over TCP (`calculateTopupFeeConfigTCP`) to split a nominal into merchant / agent / provider / internal cuts. The dashboard has no TCP, so this means porting config's fee calculators — the four ~95%-duplicated services the earlier audit flagged for consolidation. |
| `POST transactions/topup/approve` | **The balance ledger** — now `@app/balance`'s `post()`/`reserve()`, not the append-only `MerchantBalanceLog`/`AgentBalanceLog`/`InternalBalanceLog` inserts this row originally described. See the update below. |
| `POST transactions/withdraw` | Both of the above. |

`POST topup/reject` is a one-line status update and could land immediately, but shipping reject without approve isn't useful.

**Blocking, originally D17 — fixed 2026-10-12, no longer blocking in the way this paragraph describes.** Reading the legacy write path turned up three defects that affect money. Porting faithfully would reproduce them; correcting them changes financial behaviour — that needed a decision before this code could be written. It got one: `@app/balance`'s `reserve()`/`post()` (D22) solves all three, proven live in the purchase and disbursement paths (D17). What was a decision is now a known, working pattern with a reference implementation two files away (`disbursement-common.service.ts`'s `reserveTransaction`/completion/failure methods) — these three endpoints are blocked on implementation effort now, not on waiting for a call to be made.

Also unresolved as of this doc's last full pass, and it changes the ledger arithmetic: **for a WITHDRAW, is `netNominal` greater or smaller than `nominal`?** Legacy records `changeAmount: nominal` but debits `balanceActive.minus(netNominal)`, which is only correct if withdrawal fees are added on top rather than deducted. That matches the earlier audit's note ("deducted for PURCHASE/TOPUP, added on top for WITHDRAW/DISBURSEMENT") but was worth confirming rather than assuming — backwards, it leaks the fee to the merchant on every withdrawal. **Confirmed correct for DISBURSEMENT** by `ddb6778`'s implementation and its commit message ("`netNominal` is `nominal` plus fees for a disbursement, where the pay-in side subtracts them... reserving `nominal` would have let every payout overdraw the merchant by exactly the fee") — WITHDRAW is architecturally the same payout direction, so the same answer should hold, but this is inferred from DISBURSEMENT's now-shipped behavior, not yet proven by a WITHDRAW implementation that doesn't exist yet.

The controllers carry a comment at the spot where each endpoint belongs.

### End-to-end verification (real database)

Against a local Postgres with all three schemas pushed (29 tables) and a seeded `ADMIN_SUPER`:

| Check | Result |
|---|---|
| `POST /login` | 200, returns JWT + `authInfo` |
| `GET /user/profile` | 200, admin block populated, agent/merchant null |
| `GET /permissions` | 200, permission list |
| `POST /user/admin/register-agent` | 201 — `auth.User` + `auth.AgentDetail` + `config.Agent` all created |
| `POST /user/admin/register-merchant` | 201 — `auth.User` + `MerchantDetail` + `MerchantSignature` (clientId `3-<uuid>`) + `config.Merchant` (`settlementInterval` 60, not the 120 default) |
| `config.AgentShareholder` after admin-registered merchant | **empty**, correct — the registrar is not an agent |
| Duplicate email | 422 `email is already registered` |
| `MERCHANT` token on an admin route | 403 naming the role |
| Unauthenticated on any route | 401 in the standard envelope |
| **Audit trail** | `createdBy = 1` stamped on every row the admin created — confirms JwtAuthGuard → CLS → Prisma extension |
| **Transaction rollback** | Forced a `config.Merchant` PK collision mid-registration: 409 returned, **zero** orphaned `User` / `MerchantDetail` / `MerchantSignature` rows |

That last row is the one legacy could not guarantee: auth committed its own transaction, *then* made a TCP call to config, so a config failure left an orphaned user with no merchant config.

Both `config.TransactionTypeEnum` and `transaction.TransactionTypeEnum` exist as separate Postgres types in the pushed database, confirming the merged-schema `@@map` rename targets real types.

> Local test data: roles `ADMIN_SUPER`/`AGENT`/`MERCHANT`, `admin@manapay.id` / `password123456789`, plus one seeded agent and merchant. Wipe with
> `DROP SCHEMA auth, config, transaction CASCADE;` then re-push.
>
> **Superseded.** Those rows were hand-made before the seeders existed, and the role
> names predate ROLE being cut to six. A local database now comes from
> `npm run prisma:seed:auth:dev` then `npm run prisma:seed:config:dev` (auth first -
> config resolves its ids from `auth.User`). See [§8](08-seeding.md#8-seeding).

**agent-detail / merchant-detail**, same database:

| Check | Result |
|---|---|
| `GET /agent-detail`, `/dropdown`, `/:userId` | 200, flattened AgentDetail + User |
| `GET /merchant-detail?page=1&size=10` | 200 with `pagination` populated |
| `businessName` filter | case-insensitive partial match; 1 hit for `toko`, 0 for `zzz` |
| `PATCH /agent-detail/update/:userId`, detail fields only | 200; nulls dropped, untouched fields preserved |
| `PATCH` **with `email` + `password`** | 200 — email updated on `auth.User`, password re-hashed, **and the agent then signed in with the new credentials** |
| Same for merchant | 200, email and businessName both updated |
| `GET /agent-detail/999` | 404 `Agent not found` |
| Legacy's update approach, run directly | `PrismaClientValidationError: Unknown argument 'email'` — confirms D11 |

**merchant-signature + config modules**, same database (seeded 2 banks, 3 providers, 2 payment methods, 2 base fees):

| Check | Result |
|---|---|
| `common/div?div=BANK` | 200, banks as `{name: code, explain: name}` |
| `?div=PROVIDER` | 200, **INTERNAL excluded** as intended |
| `?div=PROVIDER_TOPUP` | 200, fixed single INTERNAL option |
| `?div=PAYMENT_METHOD_PURCHASE` | 200, filtered by `transactionTypes has PURCHASE` |
| `?div=BOGUS` | 422 |
| `GET /fee/config` | `feeProviderFixed: "500.00"` (Money 2dp), `feeProviderPercentage: "0.7000"` (Percentage 4dp) |
| `GET /merchant/:id/interval` | 200, `settlementInterval: 60`, null date renders null |
| `GET /merchant/:id/config` | 200; `merchantFeeConfig: null` where no override, `agentShareholders: null` when empty |
| `POST /merchant/:id/provider` | 201; `"100"` → `"100.00"`, `"0.1"` → `"0.1000"` on read-back |
| Action `D` in a batch | 201, override row removed |
| `POST /:id/agent-shareholder` summing 60% | rejected: *"Sum of agent shareholder percentage must be 100%"*, `fields` reports `"Current sum is 60.0000%"` |
| Same summing 100% | 201 |
| `GET /agent/:id/merchants` | 0 before the shareholder link, 1 after — the cross-schema join that replaced legacy's TCP call |
| Merchant rotates secret twice | new key returned each time; DB confirms `secretKey` = 2nd, `previousSecretKey` = 1st |
| `register-webhook-url` with a bad URL | 422 |
| Money with 14 integer digits | 422 at the API boundary, not a Postgres overflow |
| Percentage 150 | 422 |
| `GET /merchant/999/config` | 404 |

**balance + transaction listings**, same database (seeded 3 purchases incl. one 30 days old, plus topup / withdraw / disbursement and balance logs):

| Check | Result |
|---|---|
| `balance/merchant/3` | `149300.00` / `25000.00` — picked the newer TOPUP row over the older settlement row |
| `balance/agent/2`, `aggregate/internal` | correct snapshots |
| `aggregate/internal?providerName=NOPE` | zeroes, not an error |
| `balance/merchant/999` (no rows) | zeroes, not a 404 — no movement yet is a zero balance |
| `transactions/purchase` default window | 2 of 3 rows; the 30-day-old one correctly excluded |
| Same with an explicit 60-day range | all 3 |
| Purchase row shape | `nominal: "100000.00"`, `totalFeeCut: "700.00"` (500 + 200 from feeDetails), `createdAt: "2026-08-10T20:37:41+07:00"`, `feePercentage: "0.0000"` |
| `topup` / `withdraw` / `disbursement` listings | 1 row each, correct fields |
| `settlement/settled` vs `unsettled` | correctly split the two successful purchases by `settlementAt` |
| `status=PENDING` filter | returned only the pending row |
| `merchantId=3` on withdraw | matched `userId` 3 — withdrawals key on userId, not merchantId |
| `status=NOPE` | 422 |
| `from=notadate` | 422 `Field 'from' must be a valid date-time` |

### Standing checks

- `nest build` clean for **all five apps** (dashboard + the four transactional ones — confirms the shared-lib changes didn't regress anything).
- `eslint` clean (0 errors, 0 warnings) across `apps/dashboard` and `libs/configuration`.
- App boots; every route maps; Redis connects; Prisma reaches Postgres.
- DTO decorators tested against a **real Prisma `Decimal`**: `10000.5` → `"10000.50"`, `9750` → `"9750.00"`, 4-dp percentage `2.5` → `"2.5000"`, `Date(2026-08-10T10:32:41Z)` → `"2026-08-10T17:32:41+07:00"`. Validation rejects too many decimals, negatives, over-wide amounts, and percentages over 100.

> Two things worth remembering:
> - Prisma's `Decimal` is a **different class** from the app's `decimal.js` — `instanceof` returns false across the two. The money transform converts via `toString()` for exactly this reason.
> - `nest build` can report an error and **still emit output**. A red build here does not guarantee `dist/` is stale, which can mislead while debugging.

### Dependencies added

`@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`, `passport-local`, `argon2`, plus `@types/passport-jwt` / `@types/passport-local` — the same set legacy uses. `JWT_*` variables added to `apps/dashboard/.env.example` and `.env.local`; the access-token secret must match the auth service's, since the dashboard verifies tokens that service issues.

---
