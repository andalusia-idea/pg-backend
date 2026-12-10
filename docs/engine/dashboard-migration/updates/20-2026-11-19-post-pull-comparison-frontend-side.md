## Update — 2026-11-19 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `9ea132f` (12 commits past `b3a57bc`) against frontend `6bc1bb9`. **No commit in this pull touches `apps/dashboard`**, so every row in §2 stands as it was. The frontend has no code change since `0021acb`; `6bc1bb9` only updates `new-task.md`. What reaches the dashboard comes from `apps/settlement` and `apps/transaction` behaviour, each read in source:

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `9ea132f` | Doc: build-order Step 10, findings 10a–10f | **Frontend work — D34.** Finding 10b: a `'*'` policy in a mode other than `FOLLOW_UPSTREAM` gets one run that claims every method, so a stricter per-method policy is overtaken; and settlement only claims purchase methods. Confirmed in `enqueuer.service.ts` and `settlement.service.ts` |
| `36e7fb3` | A zero fee share gets no balance leg | No task. The registering agent's 0% shareholder row (D33 notes) was rolling back captured payments: the callback answered 500 and the provider gave up. Fee-detail rows still list the 0.00 share |
| `2427cc7` | A payout that fails at create releases its reservation | No task. "Reserved Balance" stops accumulating failed payouts. Strengthens D22: the stranded money had no way back |
| `7bc4662` | `uat-local` Jatelindo fake, plus the empty-`DisbursementResponse` fix in `jatelindo-transfer.service.ts` | No task. A payout the provider accepted (`A01`) is no longer marked FAILED; its `bankReference` may be null until the callback |
| `a48f9a5` | `docs/batch/balance-explained.md`: the payout movement | No task now. A payout reserves `netNominal`, nominal plus every fee, from AVAILABLE; it matters when withdrawal create is designed (D21) |
| `8bb4947`, `d75ec42`, `1011732`, `7935cc1`, `adb1ddc`, `845684e` | `uat-local` Steps 4–9 and the build-order doc | — Finding 9a: a QRIS create that times out leaves the purchase PENDING for good, because its `providerReference` is never written. Recovery is the reconciliation file, which doesn't exist yet |
| `ecd80f7` | Doc: the 2026-11-16 frontend blocks and D33, committed | — |

**New finding (D34), the frontend side of 10b.** Three small frontend fixes:

- the settlement-policy tab shows a method row as overriding `'*'`, which settlement doesn't guarantee for a `'*'` row in `INSTANT`/`FIXED_DELAY`/`SCHEDULED`;
- its method dropdown offers payout rails, which settlement never claims. The backend accepts them: `loadPaymentMethodNames` checks existence only;
- its `INSTANT` hint says "the moment the payment succeeds", where `INSTANT` is a ten-minute slot.

The wildcard claim itself needs a backend fix. See D34.

**Re-checked, unchanged:**

- D29 part 1: `password: "password123"` is still in both `createAgent()` and `createMerchant()`.
- D21: withdrawal create still sends `withdrawMethod`/`bankName`, and approve/reject are still stubs.
- None of the five §2.7 screens has been started.
- D31's and D33's questions are still open.

---
