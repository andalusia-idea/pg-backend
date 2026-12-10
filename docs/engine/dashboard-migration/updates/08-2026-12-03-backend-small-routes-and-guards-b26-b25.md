## Update — 2026-12-03 backend: small routes and guards (B26, B25, B24, B17)

This is item 7 of the Suggested order in [new-task-backend.md](../../new-task-backend.md): four small changes, each planned under its own heading there. Two are new routes for the frontend to switch to, one is a new refusal on a route it already calls, and one is in `apps/settlement`, where no screen sees it.

**What changes, and what the frontend does:**

| Task | Route | What changes | Frontend task |
|---|---|---|---|
| B24 | `GET super-admin/provider-names` (new) | Lists every provider name the system has a client for, and where each stands | Build Activate New Provider's options and its "not integrated yet" labels from it. Then drop `ACTIVATABLE_PROVIDER_NAMES` and `PROVIDERS_NOT_YET_INTEGRATED` |
| B17 | `GET permissions/me` (new) | The signed-in user's own role's permission rows | Point `getPermissionByAuthInfo()` at it, then tell the backend, so `GET permissions` can become admin-only |
| B25 | `POST super-admin/provider/retire` (row 59) | Refused while the provider has a settlement window in force or upcoming | Nothing required: the 422 names the windows. The confirm's "close windows first" line can stay, and could count upcoming windows too |
| B26 | none | A `'*'` `FOLLOW_UPSTREAM` policy fans out over purchase methods only | None |

**`GET super-admin/provider-names`**, SUPER_ADMIN only, like all of `super-admin/*`:

```json
[
  { "name": "MOTIONPAY", "configured": true,  "active": true,  "integrated": true },
  { "name": "TELEANJAR", "configured": false, "active": false, "integrated": true },
  { "name": "JATELINDO", "configured": true,  "active": false, "integrated": true },
  { "name": "SBI",       "configured": false, "active": false, "integrated": false },
  { "name": "NOBU",      "configured": false, "active": false, "integrated": false }
]
```

- Every `ProviderNameEnum` name except `INTERNAL`, in enum order. A name added to the enum appears here with no other change.
- `configured`: a `config.Provider` row exists, active or retired. These are exactly the names `GET super-admin/provider` returns, so Activate New Provider offers the names where it is false.
- `active`: configured and not retired.
- `integrated`: false while the provider can't carry real traffic, which is SBI and NOBU until B16. Activating one is still accepted; the flag is there for the warning. The list is `PROVIDERS_NOT_YET_INTEGRATED` in `@app/microservice`, next to the enum.

**`GET permissions/me`**, all four roles, like `GET permissions`:
- The same row shape as `GET permissions`, filtered to the caller's role from the verified token. Deleted rows are left out.
- A row with no role is left out too. A permission is a standalone row that gets assigned to a role separately, and `roleId` also goes null when its role is deleted, so such a row is assigned to nobody.
- `GET permissions` and `GET permissions/:id` are unchanged: every role still gets every row. `GET permissions` becomes admin-only once the frontend has switched, not before, or every non-admin menu breaks (D8).

**The retire refusal** (row 59) is a 422 `VALIDATION_FAILED` on `[i].name`, like the base-fee refusal:

> still has 2 settlement windows in force or upcoming (TRANSFERBANK BATCH_1, TRANSFERBANK BATCH_2) - close those first by setting their effectiveTo, because retiring leaves them in force and the window upsert refuses a retired provider

- "In force or upcoming" means any window, not soft-deleted, whose `effectiveTo` is null or still ahead. An upcoming one carries its start: `(QRIS DAILY from 2026-12-10T00:00:00.000Z)`.
- A provider that also has an active base fee gets both reasons in one message, separated by `; `.
- A provider retired before this guard, with a window still in force, is told to re-activate it, close the windows and retire it again.
- **An upcoming window can't be removed, only shortened.** `effectiveTo` must be after `effectiveFrom`, and no route deletes a window. So a provider with an upcoming window can be retired only once that window has passed. That is B22's gap, for windows instead of policies; it is noted in `new-task-backend.md`.

**B26, in `apps/settlement`:** `EnqueuerService.runsFor()` now fans a `'*'` `FOLLOW_UPSTREAM` policy out over the methods that have a window **and** can carry a purchase, because settlement claims purchases only. The purchase methods are `PURCHASE_PAYMENT_METHOD_NAMES` in `@app/microservice`: QRIS, VIRTUALACCOUNT and DIRECTEWALLET.
- **Before:** Teleanjar's `BATCH_1` / `BATCH_2` pair on `TRANSFERBANK` logged "several upstream windows for one method" for every wildcard merchant on every tick. That is 144 a day each, about a rail with nothing to settle (build-order finding 10b).
- **Unchanged:** a policy that names a method itself. Whether the policy POST should refuse a payout rail is B27, still a question.
- It fixes 10b's noise, not D34: a `'*'` run in another mode still claims every method (B14).

**Tests:**
- `apps/settlement/src/settlement/enqueuer.service.spec.ts`, new, 16 tests. They cover:
  - the fan-out over the seed's windows, with no error for `TRANSFERBANK`;
  - the two-window refusal on a purchase method, which still fires;
  - a policy naming a method, and a `'*'` policy in another mode, both unchanged;
  - `isPurchasePaymentMethod` over every enum value.

  Removing the filter fails three of them.
- `apps/dashboard/src/super-admin/super-admin.service.spec.ts`, new, 10 tests: B25's refusals, messages and query, and B24's list and role.
- `apps/dashboard/src/modules/permission/permission.spec.ts`, new, 10 tests: `/me` for each role, the unchanged `GET permissions`, and all three routes through Nest's router over HTTP. Declaring `me` after `:id` fails one of them.
- All 866 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean. `apps/transaction` and `apps/settlement` have the same `tsc` errors as before. All four in settlement are `@nestjs/schedule`, which is in `package.json` and the lockfile but not installed in this checkout's `node_modules`; `npm ci` would fix that.
- **A live run against real Postgres, 20 of 20 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations, and the real services. It checked:
  - that `PURCHASE_PAYMENT_METHOD_NAMES` matches the methods `config.PaymentMethod` gives `PURCHASE`;
  - the real enqueuer, on the engine seed's four windows and two wildcard merchants: runs for QRIS and DIRECTEWALLET only, no error, and nothing new on later ticks. The enqueuer as it was before this change logged one `TRANSFERBANK` error per merchant on the same data;
  - retire refused for windows in force, an upcoming window, a window plus a fee, and an already-retired provider, and allowed once the windows were closed through the real window upsert;
  - `provider-names` against the table;
  - `permissions/me` for each role, and over HTTP.

**The API picture now:** unchanged for the 66 frontend calls. Backend routes nothing calls: 7, adding `GET super-admin/provider-names` and `GET permissions/me` until the frontend switches to them.

**Also updated with this block:**
- in this doc: §2 rows 2 and 59, D8, D9's role table, D34, D35 and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B17, B24, B25, B26, the Suggested order, Open decisions and Appendix A.

---
