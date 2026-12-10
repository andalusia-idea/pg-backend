## Update — 2026-11-23 post-pull comparison (frontend side)

This pass compares backend `742aa16` with frontend `fcb2605`.
- **Backend:** 5 commits and a merge past `5a8147d`, which was this doc's 2026-11-20 entry. None touches `apps/dashboard`, `docs/batch/*` or this doc, so every row in §2 stands as it was.
- **Frontend:** 3 commits past `e8fc4da`, all answering D35, checked here for the first time.
- Read in source for this pass:
  - `super-admin.service.ts` (`upsertBaseFee`, `assertBaseFeeReferencesResolve`, `loadProviderCatalogue`, `findAllBaseFee`, `upsertSettlementWindow`, `assertSettlementWindowsAreUsable`, `upsertProvider`, `assertProvidersCanRetire`);
  - `config-common.service.ts`;
  - `microservice.enum.ts`;
  - `enqueuer.service.ts`;
  - config migration `20261105200000` and `config-dev.seed.ts`;
  - the two changed services below.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `f9a5a88` | A non-terminal payout callback no longer hands the reservation back | No task. "Reserved Balance" now includes PENDING payouts until a SUCCESS or FAILED callback. A Jatelindo payout answered `A01`/`E99`/`E18` that never gets a terminal callback stays reserved for good, and no dashboard route can resolve it. The frontend tracks this as a waiting item; see D22 |
| `f562a5a` | Settlement batches: `CLAIM_LIMIT` 500 → 100, with an explicit 120 s transaction timeout | No task. Before this, a merchant with a backlog could never be settled (10h). It matters for a future run/batch history screen |
| `b851c40` | Build-order 7b, 10g and 10h | — |
| `1c772b3`, `a47af71` | `uat-local` payout cron | — UAT now has payouts. Amounts ending 78–81 stay PENDING (`E18`), and 97 (`CREATE_500`) has no `bankReference` |
| `742aa16` | Merge | — |

| Frontend commit | What it is | Checked against | Result |
|---|---|---|---|
| `1b0b039` | D35 #1: Activate New Provider; the mock's provider and base-fee stores shared across fake entry files | `ProviderNameEnum`, `upsertProvider()` | ✅ Offers `ProviderNameEnum` minus `INTERNAL`, less the names the GET already returns |
| `4b60f52` | D35 #2: Add Base Fee, the existing/deleted warnings and the restore confirm. D35 #3: label normalize, `timezone` on Correct and Replace, a pre-save multi-window warning, and Close's last-window line | `upsertBaseFee()`, `assertBaseFeeReferencesResolve()`, `loadProviderCatalogue()`, `findAllBaseFee()`, `config-common.service.ts`, `upsertSettlementWindow()`, `runsFor()` | ✅ #2, #3a, #3b and #3d. ⚠️ #3c checks only windows in force today |
| `fcb2605` | Optional follow-ups: the FOLLOW_UPSTREAM hint, payout rails labelled, the base-fee provider filter, a retire warning, and display labels | `runsFor()`, `assertSettlementWindowsAreUsable()`, `PaymentMethodNameEnum` | ✅ The hint, labels and filter. ⚠️ The retire warning gives the wrong order |

**D35: the go-live gaps are closed.** A partner can now be brought live in production from the UI: activate it (row 58), add its base fees (row 56), then its windows (row 61).
- **The base-fee form can't build a triple you'd refuse:**
  - its providers are the active rows of row 60, which is your `knownProviders`;
  - its methods come from `common/div?div=PAYMENT_METHOD_<type>`, which filters on the same `transactionTypes` your POST checks.

Two small frontend follow-ups keep D35 open:
- **Retire, then close, doesn't work.**
  - The retire confirm says to close the partner's windows "separately on Settlement Windows".
  - After a retire, `assertSettlementWindowsAreUsable()` refuses those windows (`provider 'X' is not configured`), so Close, Correct and Replace all fail until the provider is re-activated.
  - The frontend will reword the confirm to say close them first, and lock a retired provider's rows.
- **The pre-save multi-window warning checks only today.**
  - `draftWillCreateMultipleInForce` returns false for a future-dated draft.
  - `inForceWindowsByMethod(now)` runs on every tick. So a future-dated window beside an open-ended one on the same method puts two in force from its start date, and `runsFor()` then skips the method.
  - That is how a partner switch on a date is entered. The frontend will compare effective periods instead.

**For you, small:**
- **Retiring a provider and its windows.** The 2026-11-20 block noted that retiring leaves a provider's windows in force. They also can't be closed afterwards, because the window upsert refuses a retired provider.
  - So the only order that works is: close the windows, deactivate the fees, retire. Recovery is re-activate, close, retire again.
  - Two options, neither urgent:
    - refuse retire while the provider has an in-force or upcoming window, as `assertProvidersCanRetire()` already does for active base fees;
    - or let an entry through for a retired provider when it only sets `effectiveTo` on a stored row.
  - Either way, D27's "Retiring one" now states the order.
- **The dev seed has a base fee your own POST would refuse:** `MOTIONPAY`/`QRIS`/`TOPUP` in `DEV_BASE_FEES` (`config-dev.seed.ts`). QRIS supports `PURCHASE` only (migration `20261105200000`).
  - It is exactly the "inserts successfully and then never matches" row that `assertBaseFeeReferencesResolve()`'s comment describes.
  - On a dev database, Super Admin > Base Fees lists it, and any edit fails with `[0].transactionType: QRIS supports PURCHASE, not TOPUP`.
  - Dropping the row, or moving it to `TRANSFERBANK`, fixes it.
- **A payout that never resolves, after `f9a5a88`.** Holding the reservation is the right call. But nothing in `apps/dashboard` can then inquire, resolve or release it, so the money stays in RESERVED until a callback that may never come. Worth deciding whether that is a provider status inquiry, a manual resolve with an audit trail, or part of D22's adjustment.

**Re-checked, unchanged:**
- D29 part 1 (the hardcoded password), D21 (withdrawal create/approve), D31's and D33's questions, and D34's backend half.
- Both nits from the 2026-11-20 block: `settlement-policy.dto.ts:248` still says `"immediately on capture"`, and `ProviderDto`'s comment is still stale.

---
