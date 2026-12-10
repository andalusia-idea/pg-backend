## Update — 2026-12-03 backend (second change): B30's small fixes with no decision in them

This is item 8 of the Suggested order in [new-task-backend.md](../../new-task-backend.md): seven items from B30 and two notes from B9, all small, none needing a decision. Two of them reach the frontend, and neither needs a change there.

**What the frontend sees:**
- **`releases` for an `INSTANT` policy** now reads `within about 10 minutes of capture`, not `immediately on capture` (`GET merchant/:merchantId/settlement-policy`, row 64). It now agrees with the tab's own hint. The frontend shows the string as it comes and matches it nowhere.
- **`GET merchant/:merchantId/interval` is removed** (row 20). It returned only `{ userId }`, and the frontend stopped calling it on 2026-10-26.

**What changed for the backend:**

| Item | What changed | Where |
|---|---|---|
| The fee cache | After a merchant-fee or shareholder save, the cached copy `apps/config` prices from is dropped **after the commit**, for every row in the batch, deletes included | `apps/dashboard`, `config-merchant.service.ts` |
| Nobu's token | Read under `NOBU`, the same key the 401 refresh already used, not `SBI` | `apps/transaction`, `nobu-qris.auth.service.ts` |
| The dev seed | The `MOTIONPAY` / `QRIS` / `TOPUP` base fee is gone. QRIS carries `PURCHASE` only, so the dashboard's own POST refused it | `apps/config/prisma/seed/config-dev.seed.ts` |
| Callback comments | The webhook services, the three MotionPay callback services, the callback controller and a Jatelindo note now say what the code does: since `503a602` the callback's status is written as it is, and the origin allowlist is the only check | `apps/transaction` |
| `askRetry` | Removed from both webhook services. Nothing has returned `retry: true` since `503a602`; a failure throws, and the controller answers 500 for it all the same | `apps/transaction` |
| The `INSTANT` wording | Built from the settlement engine's `INSTANT_SLOT_MINUTES`, so it follows the slot if the slot changes | `apps/dashboard`, `settlement-policy.dto.ts` |
| `ProviderDto`'s comment | No longer says `BaseFeeDto` lacks `isActive` and `deletedAt` | `apps/dashboard` |
| The interval route | Removed, with its service method and `MerchantIntervalDto` | `apps/dashboard` |
| `docs/upstream/sbi.md` | §6 lists the `DisbursementService.route()` branch as done. Its two credential callouts are corrected: the tracked `.env.example` carries the `SBI_*` keys empty, and no commit ever carried their values (checked in git history) | docs |

**The fee cache, in more detail.** Before, the dashboard dropped the cached fee inside the transaction, for inserts and updates only:
- A fee calculation in `apps/config` landing between that drop and the commit read the old row, which was still the committed one, and cached it again for the whole TTL, 6 hours by default. An updated fee could keep pricing at its old rate for hours.
- The `D` branch skipped the drop, so a delete-only batch left the cached copy in place.

Now each fee in the batch is dropped once, after the commit, and nothing is dropped when the batch is refused or rolls back. A reader that fetched the old row just before the commit and writes it back just after the drop can still win, but that window is one read long, not a transaction long.

**Nobu's token, in more detail.** The read and the 401 refresh used different keys, so the sharing `TokenRedis` exists for was split in two. A token minted after a 401 went where reads never look, and a later read could mint another. If Nobu revokes the previous token when it issues one, that is the refresh storm the class is there to prevent. Nobu carries no traffic yet (B16), so nothing was affected.

**For a dev database seeded before this change:** the seed only adds rows, so the old base fee and its two merchant-fee overrides stay until removed. Either reset and reseed the config database, or run:

```sql
DELETE FROM config."MerchantFee" WHERE "baseFeeId" IN (
  SELECT id FROM config."BaseFee"
  WHERE "providerName" = 'MOTIONPAY' AND "paymentMethodName" = 'QRIS' AND "transactionType" = 'TOPUP'
);
DELETE FROM config."BaseFee"
WHERE "providerName" = 'MOTIONPAY' AND "paymentMethodName" = 'QRIS' AND "transactionType" = 'TOPUP';
```

**Tests:**
- `apps/dashboard/src/modules/config-merchant/config-merchant-hygiene.spec.ts`, new, 8 tests: the cache drops for fees and shareholders, the `INSTANT` wording, and the interval route's absence. The service as it was fails all 5 cache tests.
- `apps/transaction/src/upstream/nobu/qris/nobu-qris.auth.service.spec.ts`, new, 2 tests. Both fail with the old key.
- All 876 tests in dashboard, libs, transaction, settlement and config pass. The dashboard's and config's `tsc` are clean, and `apps/transaction` and `apps/settlement` have the same errors as before. ESLint is clean on every changed file and no longer flags `askRetry`.
- **A live run against real Postgres, 9 of 9 checks.** Docker still wasn't running, so the run used PGlite with all 27 migrations. It checked:
  - **the real auth and config dev seeds:** 8 base fees and no `QRIS` / `TOPUP`. Every seeded fee passes `POST super-admin/base-fee`'s checks, so Base Fees can save the whole table, and the removed row is the one that POST refuses;
  - **the real `ConfigMerchantService`, on a single database connection,** so a read outside the transaction can only run once it has committed:
    - an updated fee is dropped when a fresh read already sees the new rate;
    - a deleted fee is dropped when a fresh read finds no row;
    - the shareholder list is dropped once, when a fresh read sees the new split;
    - a refused batch drops nothing.

    The same checks against the service as it was: it dropped the updated fee while still inside the transaction, and never dropped the deleted one;
  - **the `INSTANT` wording,** through the real policy read;
  - **the routes over HTTP:** `GET merchant/:id/interval` is a 404, and `GET merchant/:id/config` still answers.

  The cleanup SQL above was run on PGlite too.

**The API picture now:** unchanged for the 66 frontend calls. Backend routes nothing calls: 6, with the interval route gone.

**Also updated with this block:**
- in this doc: §2 rows 20 and 64, D9's role table, D32 and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B30, the Suggested order, Open decisions and Appendix A.

---
