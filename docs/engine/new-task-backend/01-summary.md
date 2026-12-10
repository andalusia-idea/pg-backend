## Summary

| | Count | What it means |
|---|---|---|
| Frontend calls to the backend | 75 | The whole surface, from `src/api/*.ts` |
| ✅ Route exists and works | 69 | Shape checked in earlier passes (`dashboard-migration.md` §2); 6 of them since 2026-11-30 (B4–B7), 4 since 2026-12-01 (B11, and B9's two notify-merchants), and 3 since 2026-12-03 (B8's settle and B9's two resend-callbacks). The 9 that had no caller gained one on 2026-12-04 and 2026-12-06 |
| 🟡 Route exists but is not built | 2 | `refresh-status` on purchases and disbursements: 422 `NOT_IMPLEMENTED` until B10 |
| ❌ No route at all | 4 | 404 today, all reconciliation, out of dashboard scope per D5. B8's settle and B9's two resend-callbacks were removed on 2026-12-01 and restored, built, on 2026-12-03 |
| Backend route nothing calls | 0 | Was 9. The frontend built B12's, B10's and B18's screens on 2026-12-06 and switched to B24's and B17's routes on 2026-12-04, so every dashboard route we serve is called. The leftover `GET merchant/:merchantId/interval` was removed in B30 |

**Done 2026-11-30, the three P0s:**
- **B1:** every read is limited to the caller. A MERCHANT sees itself, an AGENT itself and its merchants; anyone else's id is a 403.
- **B2:** every route has a role list, and a spec fails if a new route doesn't.
- **B3:** only SUPER_ADMIN and ADMIN register merchants.

**Done 2026-11-30, the money flows (B4–B7):**
- **Top-ups:** a merchant creates one, and an admin approves it, which credits the balance, or rejects it.
- **Withdrawals:** a merchant or an agent creates one, which reserves the amount plus fees. An admin approves it by hand, which pays it out of the reservation, or rejects it, which returns the reservation.
- **D21's contract** is settled. The frontend has to switch its withdrawal body to it.
- **Left out:** approval by `API` (B31), and file upload (B13, deferred).

**Done 2026-12-01, self-service (B11):** any signed-in user changes their own name and email, and their own password given the current one. SUPER_ADMIN and ADMIN need at least 16 characters.

**Done 2026-12-01, the stubbed admin actions (B8, B9):** no route answers success while doing nothing any more.
- **Notify merchant** re-sends the notification a purchase or payout settled with, and says whether the merchant's endpoint took it.
- **Settle** and **Resend Callback** were removed. That was a mistake, corrected on 2026-12-03, below.
- **Refresh Status** answers 422 until B10 builds the provider status inquiry it needs.

**Done 2026-12-02, manual balance adjustment (B12):** an admin corrects any holder's balance, bucket by bucket, with a mandatory reason, and reads the history. No bucket goes below zero, and a reservation a PENDING payout or withdrawal still holds can't be released this way.

**Done 2026-12-02, stuck payouts (B10, items 2 and 3):** an admin resolves a PENDING payout as SUCCESS or FAILED, with a mandatory reason, and it moves the same money a provider callback would. A list shows payouts PENDING longer than N hours. A late callback can no longer settle a payout a second time.

**Done 2026-12-03, small routes and guards (B26, B25, B24, B17):**
- Settlement no longer fans a wildcard policy out onto payout rails, which ends an error logged 144 times a day per merchant.
- Retiring a provider is refused while it has a settlement window in force or upcoming.
- `GET super-admin/provider-names` serves the provider enum, so the frontend needs no copy of it.
- `GET permissions/me` serves the caller's own permissions, for the menu.

**Done 2026-12-03, B30's small fixes (item 8):** a merchant fee or shareholder change now reaches `apps/config`'s fee calculation at once instead of up to 6 hours later, Nobu's token is shared under one key, and the dev seed, comments and docs say what the code does.

**Done 2026-12-03, settlement run and batch history (B18):** an admin can see every settlement run, its batches and their purchases, and a stuck view flags the runs that need a person. It catches the retry cycle of finding 10h, which the documented checks missed for days.

**Built 2026-12-03, held for review (B14):** a merchant's default `'*'` policy no longer settles a method that has its own policy, so a QRIS delay can't be overtaken by an `INSTANT` default. It is on `dev` (`636a870`) and waits for the backend dev's review before `dev` is merged to `main`.

**Done 2026-12-03, Settle and Resend Callback (B8, B9, restored and built):**
- **Settle** settles the selected rows' merchants now, under their own policies. It queues a run for each merchant and method with a row that is due, and says for every row whether it will settle, when its policy releases it, or why settlement can't take it. The policy still decides: nothing is settled early.
- **Resend Callback** re-applies a provider's final callback that was logged but never applied, to a purchase or payout still PENDING, moving the same money as the live callback. It can't land twice, against a late live callback or a second click.

The biggest gaps left, in order:

1. **A stuck payout can be resolved by hand, but not checked with its provider (B10 item 1, P1).** The admin asks the provider outside the system, then resolves. Refresh Status, for purchases and payouts, still answers 422: it waits on how the dashboard reaches the provider calls (Open decisions, question 1).
2. **Withdrawals are approved by hand only (B31, P2).** "Approve via API" answers 422 until a provider payout exists for withdrawals.

File upload (B13) is no longer a gap for now: it is deferred to a future release, and `receiptImage` stays a free string.

### All tasks at a glance

| # | Task | Priority | Area | Status |
|---|---|---|---|---|
| B1 | Scope every read and write to the caller | P0 | Authorization | ✅ Done 2026-11-30 |
| B2 | Put `@Roles()` on every dashboard route | P0 | Authorization | ✅ Done 2026-11-30 |
| B3 | Fix `MERCHANT_REGISTRAR_ROLES` (ADMIN in, AGENT decision) | P0 | Authorization | ✅ Done 2026-11-30 |
| B4 | `POST transactions/topup` (create) | P1 | Missing route | ✅ Done 2026-11-30 |
| B5 | `POST transactions/topup/approve` and `/reject` | P1 | Missing route | ✅ Done 2026-11-30 |
| B6 | `POST transactions/withdraw` (create), and settle D21's contract | P1 | Missing route | ✅ Done 2026-11-30 |
| B7 | `POST transactions/withdraw/approve` and `/reject` (stubs) | P1 | Stub | ✅ Done 2026-11-30 (`MANUAL`; `API` is B31) |
| B8 | `POST settlement/settle` (stub): decide, then remove or wire to the engine | P1 | Stub | ✅ Done 2026-12-03 (wired to the engine: queues runs under each merchant's policy; removed by mistake on 2026-12-01) |
| B9 | Purchase/disbursement resend-callback, refresh-status, notify-merchant (stubs) | P1 | Stub | ✅ Done 2026-12-03 (notify-merchant built 2026-12-01; resend-callback, removed by mistake on 2026-12-01, built 2026-12-03; refresh-status moves to B10) |
| B10 | Resolve payouts that stay PENDING (status inquiry or manual resolve), and B9's refresh-status | P1 | Missing feature | Partly done 2026-12-02: manual resolve and stuck list built; the status inquiry and refresh-status wait for a decision |
| B11 | `POST user/change-password` and `PATCH user/profile` (D36) | P1 | Missing route | ✅ Done 2026-12-01 |
| B12 | Manual balance adjustment (D22, Step 12) | P1 | Missing feature | ✅ Done 2026-12-02 |
| B13 | File upload and storage for merchant documents and top-up receipts | P1 | Missing feature | ⏸ Deferred (future release) |
| B14 | Settlement: honour a method's own policy under a non-`FOLLOW_UPSTREAM` `'*'` (D34) | P1 | Settlement correctness | Built 2026-12-03, on `dev` (`636a870`), held for review before `main` |
| B15 | Settlement: resolve a provider per run before a second QRIS provider goes live | P1 | Settlement correctness | Open |
| B16 | Finish SBI and NOBU before they can be activated | P1 | New providers | Open |
| B17 | Split `GET permissions` into management and "mine" (D8) | P2 | Contract | ✅ Done 2026-12-03 (`/me` built; `GET permissions` turns admin-only after the frontend switches) |
| B18 | Settlement run/batch history read endpoints | P2 | Missing feature | ✅ Done 2026-12-03 (shapes proposed; no frontend screen yet) |
| B19 | Excel export (Step 13) and statement comparison (Step 14) | P2 | Missing feature | Open |
| B20 | Reconciliation app (D5): the four calls the frontend makes | P2 | Out of dashboard scope | Open |
| B21 | Merchant-scoped read of its own settlement terms (D33 question 1) | P2 | Decision + route | Open |
| B22 | Retire or remove a mistaken settlement-policy row (D33 question 2) | P2 | Decision + route | Open |
| B23 | Allow clearing a merchant's shareholders to none? (D31 question) | P2 | Decision | Open |
| B24 | Endpoint that lists `ProviderNameEnum` | P2 | Contract | ✅ Done 2026-12-03 |
| B25 | Refuse retiring a provider that still has in-force windows | P2 | Guard | ✅ Done 2026-12-03 |
| B26 | Restrict the `'*'` `FOLLOW_UPSTREAM` fan-out to purchase methods | P2 | Settlement noise | ✅ Done 2026-12-03 |
| B27 | Should the policy POST refuse non-purchase methods? | P2 | Decision | Open |
| B28 | Notifications: build an endpoint, or agree the bell goes | P2 | Decision | Open |
| B29 | Business-day calendar (`businessDaysOnly`) | P2 | Missing feature | Open |
| B30 | Small fixes and doc hygiene | P2 | Hygiene | Partly done 2026-12-03: the items with no decision in them; the rest wait on Open decisions |
| B31 | Withdrawal approval by `API`: a provider payout and its callback | P2 | Missing feature | Open |
| B32 | Harden login and sessions: throttle, revocable tokens, constant-time misses, body-only credentials, Swagger | P0 | Security | Open (added 2026-12-06) |

---
