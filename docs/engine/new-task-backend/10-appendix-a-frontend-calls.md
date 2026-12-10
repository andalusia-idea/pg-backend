## Appendix A — every frontend call against the backend

Generated from `src/api/*.ts` (frontend) and `apps/dashboard/src/**/*.controller.ts` (backend) at the commits above. The `@Roles` column was regenerated from the code on 2026-11-30, after B1–B3. The handler locations, roles and statuses were regenerated again after B4–B7, the same day, and the five `user/*` rows after B11, on 2026-12-01. The settlement and purchase/disbursement rows were regenerated after B8–B9, the same day, and the `permissions` and `super-admin/*` handler lines after item 7, on 2026-12-03, the `merchant/*` config lines after item 8, the `settlement/*` lines after B18, and the settlement and purchase/disbursement rows again after B8–B9 were restored, all the same day. Re-verified against frontend `f31f0d4` (2026-12-06): 75 calls now, the 9 that had no caller included, with the same handlers and statuses. The frontend-caller column was regenerated from `src/api/*.api.ts` the same day, so its line numbers are current. It names the role list the handler or its controller declares (a handler's own list wins); the lists' members are in B2's table and `auth/auth.constant.ts`. Before B1–B3, every route below except `super-admin/*`, the two registrations and settlement-policy was open to any logged-in user. Excluded: the frontend's own mock, thirteen calls (`home/line`, `home/pie`, `notifications`, see B28, and the ten in `src/api/system.api.faker.ts` for the template's demo pages, which the frontend plans to delete) and the external region API (`emsifa.com/api-wilayah-indonesia`, called from the browser).

| # | Method | Path | Frontend caller | Backend handler | `@Roles` (2026-11-30) | Status |
|---|---|---|---|---|---|---|
| 1 | GET | `agent-detail` | `src/api/agent.api.ts:7` | `findAll` (`modules/agent-detail/agent-detail.controller.ts:38`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 2 | GET | `agent-detail/:id` | `src/api/agent.api.ts:11` | `findOne` (`modules/agent-detail/agent-detail.controller.ts:70`) | `AGENT_READ_ROLES` | ✅ Exists |
| 3 | GET | `agent-detail/dropdown` | `src/api/agent.api.ts:23` | `findAllNames` (`modules/agent-detail/agent-detail.controller.ts:58`) | `DASHBOARD_ROLES` | ✅ Exists |
| 4 | PATCH | `agent-detail/update/:id` | `src/api/agent.api.ts:45` | `update` (`modules/agent-detail/agent-detail.controller.ts:83`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 5 | GET | `agent/:id/merchants` | `src/api/agent.api.ts:17` | `findMerchantsByAgentId` (`modules/config-agent/config-agent.controller.ts:25`) | `AGENT_READ_ROLES` | ✅ Exists |
| 6 | POST | `auth-info` | `src/api/auth.api.ts:17` | `authInfo` (`auth/auth.controller.ts:36`) | none (exempt) | ✅ Exists |
| 7 | GET | `balance/adjustment` | `src/api/balance.api.ts:46` | `findAdjustments` (`modules/balance/balance.controller.ts:113`) | `BALANCE_ADJUSTMENT_ROLES` | ✅ Exists (B12). Called since 2026-12-06: the Balance Adjustment history |
| 8 | POST | `balance/adjustment` | `src/api/balance.api.ts:36` | `createAdjustment` (`modules/balance/balance.controller.ts:98`) | `BALANCE_ADJUSTMENT_ROLES` | ✅ Exists (B12). Called since 2026-12-06: Balance Adjustment. Shapes confirmed against the frontend's types the same day |
| 9 | GET | `balance/agent/:id` | `src/api/balance.api.ts:23` | `agentBalance` (`modules/balance/balance.controller.ts:140`) | `AGENT_READ_ROLES` | ✅ Exists |
| 10 | GET | `balance/aggregate/agent` | `src/api/balance.api.ts:19` | `aggregateAgent` (`modules/balance/balance.controller.ts:81`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 11 | GET | `balance/aggregate/internal` | `src/api/balance.api.ts:15` | `aggregateInternal` (`modules/balance/balance.controller.ts:63`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 12 | GET | `balance/aggregate/merchant` | `src/api/balance.api.ts:27` | `aggregateMerchant` (`modules/balance/balance.controller.ts:72`) | `BALANCE_AGGREGATE_ROLES` | ✅ Exists |
| 13 | GET | `balance/merchant/:id` | `src/api/balance.api.ts:31` | `merchantBalance` (`modules/balance/balance.controller.ts:126`) | `DASHBOARD_ROLES` | ✅ Exists |
| 14 | GET | `common/div` | `src/api/config-common.api.ts:6` | `findManyByDiv` (`modules/config-common/config-common.controller.ts:21`) | `DASHBOARD_ROLES` | ✅ Exists |
| 15 | GET | `fee/config` | `src/api/provider.api.ts:6` | `findAllConfig` (`modules/config-fee/config-fee.controller.ts:20`) | `BASE_FEE_READ_ROLES` | ✅ Exists |
| 16 | POST | `login` | `src/api/auth.api.ts:7` | `login` (`auth/auth.controller.ts:26`) | public (`@PublicApi()`) | ✅ Exists |
| 17 | GET | `merchant-detail` | `src/api/merchant.api.ts:14` | `findAll` (`modules/merchant-detail/merchant-detail.controller.ts:47`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 18 | GET | `merchant-detail/:id` | `src/api/merchant.api.ts:22` | `findOne` (`modules/merchant-detail/merchant-detail.controller.ts:76`) | `DASHBOARD_ROLES` | ✅ Exists |
| 19 | GET | `merchant-detail/dropdown` | `src/api/merchant.api.ts:28` | `findAllNames` (`modules/merchant-detail/merchant-detail.controller.ts:66`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 20 | PATCH | `merchant-detail/update/:id` | `src/api/merchant.api.ts:62` | `update` (`modules/merchant-detail/merchant-detail.controller.ts:89`) | `MERCHANT_ADMIN_ROLES` | ✅ Exists |
| 21 | PUT | `merchant-signature/allowed-ips` | `src/api/merchant-signature.api.ts:28` | `updateAllowedIps` (`modules/merchant-signature/merchant-signature.controller.ts:71`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 22 | GET | `merchant-signature/generate-secret-key` | `src/api/merchant-signature.api.ts:7` | `generateSharedSecretKey` (`modules/merchant-signature/merchant-signature.controller.ts:32`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 23 | POST | `merchant-signature/register-webhook-url` | `src/api/merchant-signature.api.ts:13` | `registerWebhookUrl` (`modules/merchant-signature/merchant-signature.controller.ts:44`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 24 | GET | `merchant-signature/status` | `src/api/merchant-signature.api.ts:21` | `status` (`modules/merchant-signature/merchant-signature.controller.ts:90`) | `MERCHANT_INTEGRATION_ROLES` | ✅ Exists |
| 25 | POST | `merchant/:id/agent-shareholder` | `src/api/config-merchant.api.ts:27` | `upsertAgentShareholder` (`modules/config-merchant/config-merchant.controller.ts:77`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 26 | GET | `merchant/:id/config` | `src/api/config-merchant.api.ts:6` | `findAllConfigByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:50`) | `DASHBOARD_ROLES` | ✅ Exists |
| 27 | POST | `merchant/:id/provider` | `src/api/config-merchant.api.ts:17` | `upsertProvider` (`modules/config-merchant/config-merchant.controller.ts:63`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 28 | GET | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:7` | `findAllSettlementPolicyByMerchantId` (`modules/config-merchant/config-merchant.controller.ts:113`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 29 | POST | `merchant/:id/settlement-policy` | `src/api/merchant-settlement-policy.api.ts:20` | `upsertSettlementPolicy` (`modules/config-merchant/config-merchant.controller.ts:91`) | `MERCHANT_TERMS_ROLES` | ✅ Exists |
| 30 | GET | `permissions` | `src/api/permission.api.ts:6` | `findAll` (`modules/permission/permission.controller.ts:31`) | `DASHBOARD_ROLES` | ✅ Exists (B17) |
| 31 | GET | `permissions/:id` | `src/api/permission.api.ts:12` | `findOne` (`modules/permission/permission.controller.ts:59`) | `DASHBOARD_ROLES` | ✅ Exists |
| 32 | GET | `permissions/me` | `src/api/auth.api.ts:12` | `findMine` (`modules/permission/permission.controller.ts:46`) | `DASHBOARD_ROLES` | ✅ Exists (B17). Called since 2026-12-04 by the ability store, which is why `permissions` and `/:id` can turn admin-only (B32 part 6) |
| 33 | GET | `reconciliation/calculate` | `src/api/reconciliation.api.ts:42` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 34 | POST | `reconciliation/file-upload/csv` | `src/api/reconciliation.api.ts:53` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 35 | GET | `reconciliation/recon` | `src/api/reconciliation.api.ts:14` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 36 | GET | `reconciliation/unrecon` | `src/api/reconciliation.api.ts:28` | — | — | ❌ Missing, out of dashboard scope (B20) |
| 37 | GET | `settlement/runs` | `src/api/settlement.api.ts:61` | `findAllRuns` (`modules/settlement/settlement.controller.ts:70`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: the Runs tab |
| 38 | GET | `settlement/runs/:runId/batches` | `src/api/settlement.api.ts:74` | `findBatchesByRun` (`modules/settlement/settlement.controller.ts:105`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: a run's batches drawer |
| 39 | GET | `settlement/runs/stuck` | `src/api/settlement.api.ts:69` | `findStuckRuns` (`modules/settlement/settlement.controller.ts:88`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B18). Called since 2026-12-06: the Stuck runs tab and its count |
| 40 | POST | `settlement/settle` | `src/api/settlement.api.ts:78` | `settle` (`modules/settlement/settlement.controller.ts:121`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B8, 2026-12-03). Removed 2026-12-01, restored |
| 41 | GET | `settlement/settled` | `src/api/settlement.api.ts:43` | `findAllSettled` (`modules/settlement/settlement.controller.ts:48`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 42 | GET | `settlement/unsettled` | `src/api/settlement.api.ts:21` | `findAllUnsettled` (`modules/settlement/settlement.controller.ts:59`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists |
| 43 | GET | `super-admin/base-fee` | `src/api/super-admin.api.ts:48` | `findAllBaseFee` (`super-admin/super-admin.controller.ts:60`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 44 | POST | `super-admin/base-fee` | `src/api/super-admin.api.ts:53` | `upsertBaseFee` (`super-admin/super-admin.controller.ts:49`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 45 | GET | `super-admin/provider` | `src/api/super-admin.api.ts:28` | `findAllProvider` (`super-admin/super-admin.controller.ts:113`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 46 | POST | `super-admin/provider` | `src/api/super-admin.api.ts:38` | `upsertProvider` (`super-admin/super-admin.controller.ts:72`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 47 | GET | `super-admin/provider-names` | `src/api/super-admin.api.ts:33` | `findAllProviderName` (`super-admin/super-admin.controller.ts:126`) | `ROLE.SUPER_ADMIN` | ✅ Exists (B24). Called since 2026-12-04 by Activate New Provider, which dropped its two hand-kept lists |
| 48 | POST | `super-admin/provider/retire` | `src/api/super-admin.api.ts:43` | `retireProvider` (`super-admin/super-admin.controller.ts:91`) | `ROLE.SUPER_ADMIN` | ✅ Exists; refused while a window is in force or upcoming (B25) |
| 49 | POST | `super-admin/register-admin` | `src/api/super-admin.api.ts:23` | `registerAdmin` (`super-admin/super-admin.controller.ts:33`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 50 | POST | `super-admin/reset-password` | `src/api/super-admin.api.ts:18` | `resetPassword` (`super-admin/super-admin.controller.ts:41`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 51 | GET | `super-admin/settlement-window` | `src/api/super-admin.api.ts:58` | `findAllSettlementWindow` (`super-admin/super-admin.controller.ts:158`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 52 | POST | `super-admin/settlement-window` | `src/api/super-admin.api.ts:63` | `upsertSettlementWindow` (`super-admin/super-admin.controller.ts:140`) | `ROLE.SUPER_ADMIN` | ✅ Exists |
| 53 | GET | `transactions/disbursement` | `src/api/transaction-disbursement.api.ts:22` | `findAll` (`modules/disbursement/disbursement.controller.ts:44`) | `DASHBOARD_ROLES` | ✅ Exists |
| 54 | POST | `transactions/disbursement/notify-merchant` | `src/api/transaction-disbursement.api.ts:40` | `notifyMerchant` (`modules/disbursement/disbursement.controller.ts:115`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9) |
| 55 | POST | `transactions/disbursement/refresh-status` | `src/api/transaction-disbursement.api.ts:34` | `refreshStatus` (`modules/disbursement/disbursement.controller.ts:97`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 422 `NOT_IMPLEMENTED` until B10 |
| 56 | POST | `transactions/disbursement/resend-callback` | `src/api/transaction-disbursement.api.ts:28` | `resendCallback` (`modules/disbursement/disbursement.controller.ts:69`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9, 2026-12-03). Removed 2026-12-01, restored |
| 57 | POST | `transactions/disbursement/resolve` | `src/api/transaction-disbursement.api.ts:54` | `resolve` (`modules/disbursement/disbursement.controller.ts:156`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B10). Called since 2026-12-06: Resolve on PENDING payouts |
| 58 | GET | `transactions/disbursement/stuck` | `src/api/transaction-disbursement.api.ts:47` | `findStuck` (`modules/disbursement/disbursement.controller.ts:138`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B10). Called since 2026-12-06: the Stuck tab. Shapes confirmed against the frontend's types the same day |
| 59 | GET | `transactions/purchase` | `src/api/transaction-purchase.api.ts:14` | `findAll` (`modules/purchase/purchase.controller.ts:40`) | `DASHBOARD_ROLES` | ✅ Exists |
| 60 | POST | `transactions/purchase/notify-merchant` | `src/api/transaction-purchase.api.ts:32` | `notifyMerchant` (`modules/purchase/purchase.controller.ts:113`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9) |
| 61 | POST | `transactions/purchase/refresh-status` | `src/api/transaction-purchase.api.ts:26` | `refreshStatus` (`modules/purchase/purchase.controller.ts:96`) | `TRANSACTION_OPERATOR_ROLES` | 🟡 422 `NOT_IMPLEMENTED` until B10 |
| 62 | POST | `transactions/purchase/resend-callback` | `src/api/transaction-purchase.api.ts:20` | `resendCallback` (`modules/purchase/purchase.controller.ts:64`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B9, 2026-12-03). Removed 2026-12-01, restored |
| 63 | GET | `transactions/topup` | `src/api/transaction-top-up.api.ts:32` | `findAll` (`modules/topup/topup.controller.ts:37`) | `DASHBOARD_ROLES` | ✅ Exists |
| 64 | POST | `transactions/topup` | `src/api/transaction-top-up.api.ts:6` | `create` (`modules/topup/topup.controller.ts:58`) | `TOPUP_REQUESTER_ROLES` | ✅ Exists (B4) |
| 65 | POST | `transactions/topup/approve` | `src/api/transaction-top-up.api.ts:12` | `approve` (`modules/topup/topup.controller.ts:73`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B5) |
| 66 | POST | `transactions/topup/reject` | `src/api/transaction-top-up.api.ts:18` | `reject` (`modules/topup/topup.controller.ts:87`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B5) |
| 67 | GET | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:32` | `findAll` (`modules/withdraw/withdraw.controller.ts:40`) | `DASHBOARD_ROLES` | ✅ Exists |
| 68 | POST | `transactions/withdraw` | `src/api/transaction-withdrawal.api.ts:6` | `create` (`modules/withdraw/withdraw.controller.ts:62`) | `WITHDRAW_REQUESTER_ROLES` | ✅ Exists (B6) |
| 69 | POST | `transactions/withdraw/approve` | `src/api/transaction-withdrawal.api.ts:12` | `approve` (`modules/withdraw/withdraw.controller.ts:81`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists, `MANUAL` only; `API` is B31 |
| 70 | POST | `transactions/withdraw/reject` | `src/api/transaction-withdrawal.api.ts:18` | `reject` (`modules/withdraw/withdraw.controller.ts:95`) | `TRANSACTION_OPERATOR_ROLES` | ✅ Exists (B7) |
| 71 | POST | `user/admin/register-agent` | `src/api/agent.api.ts:29` | `registerAgent` (`modules/user/user.controller.ts:94`) | `AGENT_ADMIN_ROLES` | ✅ Exists |
| 72 | POST | `user/admin/register-merchant` | `src/api/merchant.api.ts:34` | `registerMerchant` (`modules/user/user.controller.ts:81`) | `MERCHANT_REGISTRAR_ROLES` | ✅ Exists (B3) |
| 73 | POST | `user/change-password` | `src/api/user.api.ts:11` | `changePassword` (`modules/user/user.controller.ts:66`) | `DASHBOARD_ROLES` | ✅ Exists (B11) |
| 74 | GET | `user/profile` | `src/api/user.api.ts:6` | `profile` (`modules/user/user.controller.ts:36`) | `DASHBOARD_ROLES` | ✅ Exists |
| 75 | PATCH | `user/profile` | `src/api/user.api.ts:15` | `updateProfile` (`modules/user/user.controller.ts:49`) | `DASHBOARD_ROLES` | ✅ Exists (B11) |

**Backend route nothing calls: none, since 2026-12-06.** The nine that had none are rows 7 and 8 (B12), 57 and 58 (B10), 37, 38 and 39 (B18), 32 (B17) and 47 (B24): the frontend switched to B17's and B24's routes on 2026-12-04 and built B12's, B10's and B18's screens on 2026-12-06. `GET merchant/:merchantId/interval`, the leftover, was removed in B30 (2026-12-03). `GET app` and `GET health` are infrastructure, and `POST login` and `POST auth-info` carry no role list by design.

Backend handler paths are relative to `apps/dashboard/src/`.
