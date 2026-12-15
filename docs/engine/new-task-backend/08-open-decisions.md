## Open decisions

**As of 2026-12-03.** Every open task appears here. B14 is built and waits only for its review (question 3). B30 is split item by item.

Part 1 is the questions to answer; part 2 is what is being built without an answer, in case anything there should change first.

**Part 1: questions to answer, most urgent first**

| # | Task | Who decides | The question |
|---|---|---|---|
| 1 | B10 item 1 and refresh-status, B31 | Backend dev | How does the dashboard reach the provider calls in `apps/transaction`? §1 rules out inter-service calls. The ways named so far: an internal endpoint or queue in `apps/transaction`; the provider clients moved into a library; or a request row that `apps/transaction` picks up itself. One answer unblocks all three |
| 2 | B31 | Backend dev | Which provider pays a withdrawal approved by `API`? The fee was charged at create from the merchant's routed provider, so paying through another changes the real cost |
| 3 | B14 | Backend dev | Review the fix before `dev` next reaches `main` (built 2026-12-03, `636a870` on `dev`): a `'*'` run skips methods with their own in-force policy. Keep it, or revert `636a870` and fan every mode out per method instead, as `FOLLOW_UPSTREAM` does? The diff is one method and one SQL line in `settlement.service.ts`, with its spec |
| 4 | Provider callbacks (B9 note) | Backend dev | Since `503a602`, the webhook services trust the callback body, and the IP allowlists are the only gate. Is that the intended design, or should the status re-read come back? Since item 8 (2026-12-03) their comments say what the code does now. Since 2026-12-03 resend-callback re-applies a logged callback with the same trust, so if the re-read comes back it should use it too |
| 5 | B16 | Backend dev | Until SBI and NOBU are finished, should `POST super-admin/provider` refuse to activate them? Today only the frontend's "not integrated yet" caution stops an admin routing merchants to a provider that can't carry the money. Since B24 the backend reports both as `integrated: false`, so a refusal would be one check against `PROVIDERS_NOT_YET_INTEGRATED` |
| 6 | B16 | The providers, through the backend dev | SBI: base URL, a live capture to check the signature, callback IPs, the `RC:31` reversal path. NOBU: its payin API |
| 7 | Merchant webhook URLs (B9 note) | Backend dev | Refuse private and link-local addresses at registration, `169.254.169.254` included? Both apps POST to whatever a merchant registers. A UAT setup that registers one would need an exception |
| 8 | Merchant notifications (B9 note) | Backend dev | They go out unsigned. When does Step 13 of `merchant-signature-implementation.md` resume? |
| 9 | B30: `totalFeeCut` | Backend dev | Go ahead and skip the MERCHANT row in `mapFeeDetails`? It changes the figure on every listing, to the frontend's own definition (nominal minus net nominal) |
| 10 | B30: credentials | Backend dev (an action, not a choice) | Have the MotionPay and Jatelindo credentials in git history since `7bd58d8` been rotated? |
| 11 | B11, B32 part 2 | Backend dev | A password change leaves issued tokens valid until they expire, because the JWT carries no password version. So do a Super Admin reset, a deleted account and a logout, for 12 hours (raised 2026-12-06, B32). How should a token be revoked: a `tokenVersion` on `User` signed into the token, or a Redis deny-list by `jti`? |
| 12 | B19, and B13 when it returns | Backend dev | Storage: MinIO, as Step 13 plans, and who provisions it? Does the reconciliation app (B20) take Step 14, the statement comparison? Step 14 also needs each upstream's export format |
| 13 | B22 | Backend dev | Add a retire for a policy row that hasn't taken effect yet, or document the procedure? Settlement windows have the same gap: since B25, a provider with an upcoming window can't be retired until that window has passed, because a window can be shortened but not removed |
| 14 | B27 | Backend dev | Refuse non-purchase methods on the policy POST, as the base-fee POST checks transaction types? B26 removed the noise from `'*'` policies; a policy that names a payout rail itself still logs it on every tick |
| 15 | B30: D10 | Backend dev | How to baseline migrations on the dev database, which has tables from `db push` but no migration history? |
| 16 | B30: callback principal | Backend dev | Give NOBU its own principal (e.g. `RESERVED_01`, id 6), instead of sharing `SYSTEM_05` with SBI? |
| 17 | B30: `DEV_PROVIDERS` | Backend dev | Every dev reseed activates SBI and NOBU. Intended? |
| 18 | B30: withdrawal fees | Backend dev, product | Agent and USDT withdrawals pay no fee since B6. Keep that, or add a fee model? |
| 19 | B30: registrar 0% shareholders | Product, with the frontend | Should the shareholder tab's even split skip the 0% rows from merchants agents registered before B3? |
| 20 | B20 | Product, with the frontend | Hide Reconciliation until its app exists (the frontend's W15)? |
| 21 | B21 | Product | May a merchant read its own settlement terms? If yes, a small read route |
| 22 | B23 | Product | May a merchant's shareholders be cleared to none? Today a batch that deletes them all is refused |
| 23 | B28 | Product | Build notifications, or remove the bell? |
| 24 | B29 | A partner | Its holiday rules, before `businessDaysOnly` can be built |
| 25 | B15 | Nobody; it waits for B16 | Only matters once a second QRIS provider can carry money |
| 26 | B30: `BASE_FEE_READ_ROLES` | Us, now | Drop MERCHANT once the merchant config page loads `fee/config` for admins only. Nothing to decide; listed so it isn't lost. **Unblocked on 2026-12-08:** the frontend gated that query — `useProviders({ options: { enabled: isAdmin } })` in `config-merchant-provider/index.tsx` — and proved it with a browser test, so nothing of ours waits on them any more. See the hand-off note in this folder. Named by description here, not by their task number: that number has since moved twice |
| 27 | B18 | Backend dev, with the frontend | A `FAILED` run stays in the stuck view for good. A later `DONE` run of the same policy has already claimed what it left, so what should end its place there: hide it once such a run exists, an acknowledge or reset action, or nothing? The sweeper's message suggests a manual reset to `PENDING`, which today only SQL can do |

**Part 2: being built without an answer, unless one of these should change**

| Task | What will be built | Where it reaches |
|---|---|---|
| B12 (built 2026-12-02) | Refuse an adjustment that takes a bucket below zero, or that releases what a PENDING payout or withdrawal still holds in RESERVED. A move between buckets is two legs in one request. A second identical adjustment within a minute is a 409. MERCHANT, AGENT and INTERNAL holders, deleted ones included; any bucket, PENDING included; SUPER_ADMIN and ADMIN only; a reason is mandatory, evidence optional | `apps/dashboard` |
| B10, items 2 and 3 (built 2026-12-02) | Resolve a payout to SUCCESS or FAILED with a mandatory reason, only while it is PENDING and only with a reservation; no minimum age. The reason goes into `metadata.manualResolution`, since `TransactionAudit` has no column for it. The merchant is notified automatically, as the callback does. The payout movement builders moved to `libs/balance`; the payout callback's update is conditional on PENDING, and a callback contradicting a recorded final status is logged as a warning | `apps/dashboard`, `libs/balance`, `apps/transaction` |
| B14 (built 2026-12-03, `636a870` on `dev`) | The smaller option: a `'*'` run skips the merchant's methods with a policy in force at the run. Held for review (question 3) | `apps/settlement` |
| B26 (built 2026-12-03) | The `'*'` `FOLLOW_UPSTREAM` fan-out covers purchase methods only, from a hand list in `@app/microservice` (`PURCHASE_PAYMENT_METHOD_NAMES`), since settlement can't read `config.PaymentMethod` | `apps/settlement`, `libs/microservice` |
| B25 (built 2026-12-03) | Retiring a provider is refused while it has in-force or upcoming windows, in the same 422 as the base-fee refusal. An already-retired provider with a live window is told to re-activate, close and retire again | `apps/dashboard` |
| B24 (built 2026-12-03) | A route, `GET super-admin/provider-names`, rather than a `common/div` value. `INTERNAL` left out; `configured`, `active` and `integrated` per name; the not-integrated list next to the enum in `@app/microservice` | `apps/dashboard`, `libs/microservice` |
| B17 (built 2026-12-03) | `GET permissions/me` first, leaving out rows with no role. `GET permissions` becomes admin-only only after the frontend switches | `apps/dashboard` |
| B30: fee cache (built 2026-12-03) | Every row of a fee or shareholder batch, deletes included, drops its Redis entry after the commit, and none if the batch fails | `apps/dashboard`, read by `apps/config` |
| B30: Nobu token (built 2026-12-03) | Nobu's token is cached under `NOBU`, not `SBI` | `apps/transaction` |
| B8 (built 2026-12-03) | Settle queues a `SettlementRun` due now per selected merchant and payment method with a row due under its policy, `createdBy` the admin, and none when a PENDING run is waiting; it settles nothing itself. Each row is answered with its outcome, worked out with the engine's own policy lookup and functions | `apps/dashboard`, `apps/settlement` (policy functions only) |
| B9 resend-callback (built 2026-12-03) | Only for PENDING rows; the newest logged callback; the provider's own mapper; applied as the live callback, with the shared fee and ledger builders. A paid purchase with no fee configuration is refused (422), where the live path credits the gross. A payout's `paidAt` is when the callback arrived | `apps/dashboard`, `apps/transaction` (mappers split out), `apps/config` and `libs/microservice` (fee arithmetic moved), `libs/balance` (payin builder) |
| B18 (built 2026-12-03) | Admins only. `attention` as `FAILED`, `RETRIED`, `LEASE_EXPIRED` or `OVERDUE`, with the sweeper's own thresholds and the documented query's hour; the stuck view keeps `FAILED` runs. A batch's purchases through `batchId` on `settlement/settled`. Read from the replica | `apps/dashboard`, `apps/settlement` (constants only) |

---
