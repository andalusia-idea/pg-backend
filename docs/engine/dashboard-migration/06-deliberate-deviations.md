## 6. Deliberate deviations from legacy

Everything else is a faithful port. These four are intentional, and each is behaviour-preserving:

1. **`ApiError`** drops legacy's `DependencyErrorContext` / dependency-failure factories. Those existed to describe inter-service TCP call failures; the dashboard makes no such calls.
2. **`PrismaClientKnownExceptionFilter`** is a lookup map covering request-time codes (P1xxx connection, P2xxx query engine) instead of legacy's ~90-case switch. The P3xxx (migrate), P4xxx (db pull) and P6xxx (Accelerate) branches it also listed are unreachable from a request handler. Unmapped codes still return their code as `PRISMA_<code>`. It also strips Prisma's nested `driverAdapterError` from the response — that object quotes raw SQL and relation names, which is schema disclosure; it stays in the logs.
3. **Profile-table resolution on login** uses an explicit role→profile map keyed on `UserRoleEnum`, rather than legacy's substring test (`role.includes('admin')` checked before `'merchant'`). Identical results for today's eight roles — it only works in legacy because of the check order, so a future `MERCHANT_ADMIN` would silently resolve to the admin table.
4. **The dashboard's `schema.prisma` is generated, not hand-maintained** — see §6.1.

Also worth noting, in `LocalStrategy`: legacy constructed an `UnauthorizedException` and never threw it, so a bad password fell through as a null user. The port throws.

### 6.1 The merged schema is generated

`apps/dashboard/prisma/schema.prisma` is produced by `apps/dashboard/prisma/merge-schema.js`, which concatenates the auth, config and transaction schemas:

```bash
npm run prisma:merge:dashboard && npm run prisma:generate:dashboard
```

It was previously a hand-copied concatenation, which would silently drift whenever a source schema changed — and did: the Money/Percentage precision rework landed in `apps/config` and `apps/transaction` while the dashboard's copy kept the old types.

The script also owns the enum-collision rename. Config and transaction each declare their own `TransactionTypeEnum` (necessary — Prisma requires every `@@schema` block to be self-contained), but Prisma needs globally unique identifiers within one file. So config's copy becomes `TransactionTypeEnumConfig` with `@@map("TransactionTypeEnum")` pointing back at the real Postgres type. **The rename is local to the dashboard's client; the database is untouched.** If a source schema ever stops declaring a renamed enum, the script fails loudly rather than silently skipping the rename.

The output carries a `DO NOT EDIT` banner. Edit the source schemas, then re-run.

> Reminder: the dashboard **never migrates** — its `prisma.config.ts` throws on any `migrate` invocation, and no `prisma:migrate:*:dashboard` script exists. Each owning app migrates its own tables. See D10.
