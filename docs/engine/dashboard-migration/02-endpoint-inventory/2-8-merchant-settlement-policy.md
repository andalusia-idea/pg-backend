### 2.8 Backend-first: merchant settlement policy (added 2026-11-13)

Not super-admin routes, unlike §2.7. These sit in `ConfigMerchantController`
beside the fee and shareholder writes, because a merchant's settlement terms are
per-merchant commercial configuration and an ADMIN owns them. They are the only
two routes in that controller with an enforced role — see the note under the
table.

| # | Method | Path | Legacy module | Frontend caller | Role | Status | Issue & Responsible | Request Body / Requirement |
|---|---|---|---|---|---|---|---|---|
| 63 | POST | `merchant/:merchantId/settlement-policy` | *(none — new)* | `upsertSettlementPolicies` — **matches, fixed 2026-11-16 (D33)** | `SUPER_ADMIN`, `ADMIN` (**enforced**) | ✅ Live (2026-11-13) | None blocking. The frontend sends an array upsert on `(paymentMethodName, effectiveFrom)`: a **new `effectiveFrom` supersedes** the terms before it, closing them in the same transaction, and the **same `effectiveFrom` corrects** that row in place, resent exactly as the GET returned it. `businessDaysOnly` is always sent `false`. `effectiveTo` is omitted to leave a stored end date alone. **Frontend, small (2026-11-19, D34) — done in `d35773d`:** a `'*'` row in `INSTANT`/`FIXED_DELAY`/`SCHEDULED` settles every method, so the tab and the modal now warn when such a row coexists with method rows. The dropdown offers only purchase methods, and the `INSTANT` hint is reworded. Checked against `runsFor` on 2026-11-20 | Array of `UpsertMerchantSettlementPolicyDto { paymentMethodName: "*" \| method, mode: INSTANT\|FOLLOW_UPSTREAM\|FIXED_DELAY\|SCHEDULED, delayDays?: 0-31, releaseTimes?: ["HH:MM"], businessDaysOnly: false, effectiveFrom: ISO, effectiveTo?: ISO\|null }`. **No `merchantId` in the body** — it is the path parameter |
| 64 | GET | `merchant/:merchantId/settlement-policy` | *(none — new)* | `getMerchantSettlementPolicies` — **matches, fixed 2026-11-16 (D33)**: reads `releases`/`deletedAt` and splits Current/Upcoming/History | `SUPER_ADMIN`, `ADMIN` (**enforced**) | ✅ Live (2026-11-13) | None blocking. Carries a derived `releases` string (`"T+2 at 10:00"`, `"daily at 06:00, 12:00"`, `"when the upstream settles"`, and for `INSTANT` `"within about 10 minutes of capture"` since 2026-12-03, `"immediately on capture"` before), so a listing row needs no mode-switching logic. 404 on an unknown merchant rather than an empty list | — returns `MerchantSettlementPolicyDto[]`: `id`, `merchantId`, `paymentMethodName`, `mode`, `releases`, `delayDays`, `releaseTimes`, `businessDaysOnly`, `effectiveFrom`/`effectiveTo`/`deletedAt` as `+07:00` ISO. Superseded and retired rows included, newest terms first per method |

> **These two carry `@Roles(SUPER_ADMIN, ADMIN)` and the rest of the controller
> does not.** Rows 20, 21, and the fee and shareholder POSTs have
> `@CheckPolicies()` alone, which enforces nothing (D3), so they are reachable
> by any authenticated role today — including a MERCHANT. That is tracked under
> D3 and was not a reason to ship a new route open: a merchant who could put
> itself on `INSTANT` would be writing itself a credit line against money we
> have not received. AGENT is excluded too, since an agent should not set the
> fees it earns a share of.

---
