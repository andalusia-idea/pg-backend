## 8. Seeding

Three seeders, one per schema-owning app. The dashboard has none — it owns no tables.

```bash
npm run prisma:seed:auth          # engine only
npm run prisma:seed:auth:dev      # engine + dev fixtures
npm run prisma:seed:config        # nothing to do, and says so
npm run prisma:seed:config:dev    # dev fixtures
npm run prisma:seed:transaction      # nothing to do, and says so
npm run prisma:seed:transaction:dev  # dev fixtures
```

**As of 2026-11-09 the transaction seeder has no engine tier either**, and for
two independent reasons. A production `transaction` schema is correct precisely
when its tables are *empty*, because almost everything in it is a record of
something that happened. And the `settlement` schema riding along in the same
migrations no longer needs one: `UpstreamSettlementWindow` was seeded there
because the seed was the only way a row could exist at all, and
`POST /super-admin/settlement-window` (**D26**) replaced that. A production
schedule is now transcribed from the partner notice through the API, the same as
base fees and providers.

The four published windows — two MotionPay, two Teleanjar — moved to the dev
tier, where they are a convenience so a development database has plausible
schedules without anyone hand-posting them. The seed's `update: {}` still means
re-running never overwrites a correction made through the API, which matters
more now that the API is where real rows come from. They are seeded before the
dev tier's `auth.User` lookup, because a window belongs to nobody and has
nothing to resolve.

The general rule here was learned from **D27**, one table over: deciding
something stays out of the engine tier is only half the work, because a tier
with no production path leaves production with nothing. `UpstreamSettlementWindow`
has one now. `BusinessDayCalendar` is the remaining table in that shape, and it
is deliberately unbuilt.

`MerchantSettlementPolicy` is not seeded at all — `registerMerchant` creates the
default row in the same transaction as the merchant.

**As of 2026-11-06 the config seeder has no engine tier.** Every piece of config
engine data is written by a migration, so a fresh database holds it after
`migrate deploy` with no seed step at all:

| Migration | Writes |
|---|---|
| `20261105170000_named_principals` | Agent Internal's `config.Agent` row |
| `20261105200000_provider_and_payment_methods` | the INTERNAL provider, the payment-method vocabulary |
| `20261106090000_bank_catalogue` | the 95-row bank catalogue |

`apps/config/prisma/seed/index.ts` stays because `prisma.config.ts` names it as
the seed entry point and `migrate reset` invokes it, but with no `--dev` it
reports that there is nothing to do rather than printing an empty section.

**Order still matters, for the dev tier only.** Config's dev fixtures resolve
`config.Agent.id` / `config.Merchant.id` from `auth.User` by email, so auth runs
first. There is no cross-schema foreign key to enforce this — Prisma cannot
express one across `multiSchema` clients — so the dev tier skips with a message
rather than writing rows that point at users who do not exist. The config
migrations do not depend on the auth seed; `20261105170000_named_principals`
reads `auth."User"` to *assert* that id 22 is `agentinternal@pg.id`, and guards
that check with `to_regclass` so it is a no-op on a database where auth has not
migrated yet.

### Two tiers

| Tier | Contents | Safe in production |
|---|---|---|
| **engine** | auth only: 6 roles, 5 system + 10 scheduler + 5 reserved accounts, `superadmin@pg.id`, `agentinternal@pg.id`. Config has no engine tier — see the migration table above. | yes |
| **dev** | auth: 4 agents + 4 merchants + signatures. config: third-party providers, their config rows, provider fee config, fee overrides, shareholder splits. | **no** — refuses to run under `NODE_ENV=production` |

Engine is the data the system cannot boot without. Dev is everything ported from
the legacy seed to make a fresh local database usable.

Every step is an upsert, so re-running fills in what is missing and never
overwrites a value corrected in the database. Verified: three consecutive full
runs leave identical row counts.

### Things worth knowing

**Agent Internal is engine data, and its id is now pinned.** Merchants used to
be onboarded by an agent, with the internal team signing in as
`agentinternal@pg.id` to do it, and `registerMerchant` gave the registering
agent a 0% `AgentShareholder` row. Since 2026-11-30 (D29 part 3) only
SUPER_ADMIN and ADMIN register merchants, and `registerMerchant` writes no
shareholder row at all. `agentinternal` is still the internal team's agent: an
admin names it as a merchant's shareholder like any other.

Until 2026-11-05 it landed on id 22 by coincidence: the sequence starts at 20
and the auth seed happened to upsert `superadmin` first. Reordering those two
upserts, restoring a dump or importing a legacy user moved it with no error.
`20261105150000_named_principals` now pins both accounts (21 and 22) and the
config side asserts the pairing, so the id is a contract rather than an
accident. Full write-up in `docs/engine/named-principals.md`.

**Permissions are deliberately not seeded.**

**Only INTERNAL is an engine provider.** INTERNAL is the house provider —
transactions settled by us rather than routed out — so it exists everywhere.
Everything else in `ProviderNameEnum` is a commercial integration that exists in
an environment because a contract was signed and credentials were issued, so the
dev tier seeds those. It is derived by subtraction rather than listed, so a new
provider added to the enum lands in dev automatically. Note that
`BaseFee.providerName` is a real foreign key to `Provider.name`, which is why the
dev tier writes its providers before its fee rows.

**Provider fee rates are dev-only, and invented.** Real rates are commercial terms
from a signed agreement and must be entered through the dashboard's fee-config
screens. A production database carrying plausible-looking but fictional rates is
worse than one carrying none — nothing fails loudly, the fees are simply wrong and
every settlement quietly mis-splits.

This is also why `BaseFee` is the one piece of config data with **no** migration,
while everything else in the table above moved into one. The write path is
`POST /super-admin/base-fee` (D25). The dev seed's 9 rows stay dev-only.

**The bank list was de-duplicated.** The legacy list held 97 entries under 91
distinct codes, and `Bank.code` is the primary key — it would have thrown P2002
partway through. Renamed banks collapsed to one entry; Bank NTB / Bank SulutGo were
split across 127 / 128. That resolved list is now
`20261106090000_bank_catalogue`, 95 rows: the 91 banks plus four e-wallet
pseudo-banks. The four are load-bearing — `common/div?div=BANK` and `div=EWALLET`
read one table and split it by testing `code` against `EWalletEnum`, so
`div=BANK` returns 91 and `div=EWALLET` returns 4.

**`--dev` needs a `--` separator.** `prisma db seed` spawns the seed as a child
process and only forwards arguments after `--`. The npm scripts therefore end in a
bare `--`, which looks like a typo but is load-bearing: without it the flag is
swallowed and the dev tier is skipped *silently* rather than erroring.

`prisma migrate reset` also runs these, via `migrations.seed`. It passes no
arguments, so a reset restores auth engine data only — the right default for a
command that just wiped the database. For config there is nothing left for that
step to do: the reset re-applies the migrations, which is where its engine data
now comes from.
