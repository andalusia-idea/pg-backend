## Update — 2026-11-30 backend (second change): top-ups and withdrawals write for real

The next tasks of [new-task-backend.md](../../new-task-backend.md), B4–B7. Before this, top-up create, approve and reject and withdrawal create had no route at all, and withdrawal approve and reject were stubs. Now all six write rows and move balances, except withdrawal approval by `API`, which is refused. This settles D21. **B13 (file upload) is deferred to a future release, as decided:** `receiptImage` stays a free string.

**What each route does now:**

| Route | Roles | Effect |
|---|---|---|
| `POST transactions/topup` | `TOPUP_REQUESTER_ROLES`: MERCHANT | A PENDING top-up for the caller's own merchant, with its fee rows. No money moves |
| `POST transactions/topup/approve` | `TRANSACTION_OPERATOR_ROLES` | PENDING → SUCCESS. Credits the merchant's AVAILABLE with `netNominal`, and the house's and agents' cuts (`TOPUP_APPROVED`) |
| `POST transactions/topup/reject` | `TRANSACTION_OPERATOR_ROLES` | PENDING → CANCELLED. No money moves |
| `POST transactions/withdraw` | `WITHDRAW_REQUESTER_ROLES`: MERCHANT, AGENT | A PENDING withdrawal for the caller. Reserves `netNominal` (the amount plus fees) from AVAILABLE into RESERVED, in the same transaction. Short of AVAILABLE: 422 `INSUFFICIENT_BALANCE`, and no row |
| `POST transactions/withdraw/approve` | `TRANSACTION_OPERATOR_ROLES` | `MANUAL`: PENDING → SUCCESS. Consumes the reservation and credits the house's and agents' cuts (`PAYOUT_COMPLETED`). `API`: 422 `NOT_IMPLEMENTED` |
| `POST transactions/withdraw/reject` | `TRANSACTION_OPERATOR_ROLES` | PENDING → CANCELLED. The reservation goes back to AVAILABLE, whole (`PAYOUT_FAILED`) |

Every approve and reject:
- **works from PENDING only.** Any other status is a 409, and an unknown id is a 404;
- **happens once.** The status change is a conditional update, so a double click or a second admin gets a 409. The ledger's unique key is a second guard behind it;
- **is recorded.** It writes a `TransactionAudit` row (`source: 'admin'`), the row's `updatedBy` is the admin, and so is `createdBy` on the balance entries. A manual approval also writes `additionalInfo: { approvalMethod: 'MANUAL' }`.

A withdrawal with no reservation is refused with a 409 on approve and reject, rather than moving money that was never held. Such a row could only have been written before this flow existed.

**The contract (D21, settled):**

`POST transactions/withdraw`:
```json
{
  "nominal": "50000.00",
  "paymentMethodName": "TRANSFERBANK",
  "bankCode": "014",
  "accountNumber": "1234567890",
  "accountHolderName": "PT Contoh"
}
```
- `nominal`: a decimal string, like every money field (§4.1). It is what the holder receives; the fees go on top.
- `paymentMethodName`: `TRANSFERBANK` or `USDT`. It is the name and values the listing already returns, and it replaces `withdrawMethod` (`BANK` becomes `TRANSFERBANK`).
- `bankCode`: TRANSFERBANK only, and required there. It is the `name` that `common/div?div=BANK` returns, which is the bank code, not the `explain` display name. An unknown code, or an e-wallet code, is a 422.
- `accountNumber`: TRANSFERBANK only, and required there. It must match `^\d{8,17}$`, the frontend's rule, now enforced on the server too.
- `accountHolderName`: TRANSFERBANK only, optional.
- USDT takes none of the three, and sending any of them is a 422.
- `userId` is ignored, and dropped by the validation pipe. The holder is always the caller.

The other bodies:
- `POST transactions/topup`: `{ "nominal": "100000.00", "receiptImage"?: string }`. `userId` is ignored here too. `receiptImage` is an optional free label until B13; it is stored as sent, or as an empty string.
- `POST transactions/withdraw/approve`: `{ "withdrawalId": 42, "approvalMethod": "MANUAL" }`. `approvalMethod` is now required.
- `POST transactions/withdraw/reject`: `{ "withdrawalId": 42 }`. On both, `withdrawalId` is the numeric `id`, as a number or a numeric string, so the frontend's `String(record.id)` works unchanged.
- `POST transactions/topup/{approve,reject}`: `{ "topupId": 42 }`, unchanged.

Both creates answer 201 with the new row in `data`, in the listing's shape.

**Fees:**
- **Top-up:** the merchant's INTERNAL / TRANSFERBANK / TOPUP fee, taken out of `nominal`.
- **A merchant's bank withdrawal:** its TRANSFERBANK / WITHDRAW fee, added on top. The provider is the one the merchant has that fee for, as `findProfileProvider` routes a merchant.
- **An agent's withdrawal, and any USDT withdrawal:** no fee, and the provider is recorded as INTERNAL. The schema has nowhere to configure one: `MerchantFee` is per merchant, and there is no USDT payment method to hang a base fee on.
- **No fee configured is a 422 `FEE_NOT_CONFIGURED`** naming the rail, never a silent zero. So is a rail configured for two providers.
- **How it splits:** by the rule `apps/config`'s calculators use. Each cut is rounded half-up to the cent before the net is taken, so `netNominal` always equals `nominal` minus (top-up) or plus (withdrawal) the stored fee rows. The shareholders' rounding residual goes to the largest share, so the agent legs add up to the agent cut exactly.
- **Setup a top-up needs, in any environment:** a super admin adds the INTERNAL / TRANSFERBANK / TOPUP base fee (Super Admin › Base Fees), then gives each merchant a fee on it (the merchant's provider tab). Neither exists in production yet. The dev seed has both for merchant1 and merchant2, but at zero, so a dev top-up carries no fee until an admin sets one.

**For the frontend.** None of these calls worked before, so nothing that worked breaks:
1. **Withdrawal create:**
   - send `nominal` as a string;
   - send `paymentMethodName` (`TRANSFERBANK` / `USDT`) instead of `withdrawMethod`;
   - send `bankCode`, taken from the BANK dropdown's `name`. Today the dropdown's value is `explain`, sent as `bankName`;
   - optionally, send `accountHolderName`.

   Until then the 422 names `nominal` and `paymentMethodName`.
2. **Top-up create:**
   - send `nominal` as a string;
   - stop sending `receiptImage: String(values.receiptImage)`. With the upload field commented out, that sends the literal `"undefined"`, which the backend stores as written.
3. **Top-up actions:** show approve and reject on PENDING rows only. The SUCCESS row's reject and the FAILED row's approve now answer 409. A rejected top-up is CANCELLED, which already shows no buttons.
4. **"Approve via API" on withdrawals:** disable it on every row until API approval exists, not only on USDT rows. It answers 422 today.
5. **A rejection is CANCELLED, on both pages, not FAILED.** FAILED is kept for a payout a provider refuses.

**Not done:**
- **Withdrawal approval by `API`** means sending the payout through a provider. The dashboard has no client to the upstream integrations, which live in `apps/transaction`, and that app's payout callbacks only match `DisbursementTransaction`. It is now its own task, B31.
- **B13, file upload:** deferred, as decided.
- **D22's manual adjustment** remains the only way to correct a balance, and the only way out for a withdrawal row with no reservation.

**Changed outside `apps/dashboard`:** `libs/balance`. `BalanceService.post()` and `reserve()` now take a structural `BalanceWriteTx` instead of `apps/transaction`'s client type. Both apps' generated clients satisfy it as generated, with no cast. The two generated client types cannot be assigned to each other, so typing against either one locked the other out. `BalanceTx` is unchanged for the existing callers.

**Raised, not changed (ground rule §1):**
- **`totalFeeCut` on every listing is too large.** `mapFeeDetails` sums every fee row, including the MERCHANT row, which holds the holder's own net rather than a fee. The frontend's tooltip says it is "nominal minus net nominal". It affects purchases, disbursements and settlement already, and now top-ups and withdrawals. The fix is one line: skip the MERCHANT row. It waits for a go-ahead.
- **Deleting a merchant fee or shareholder doesn't clear `apps/config`'s Redis fee cache.** In `config-merchant.service.ts`, the `D` branch `continue`s past the cache delete. A delete-only batch leaves the fee or shareholder in use for purchases and disbursements until the cache expires. Logged in B30. The dashboard's own fee reads go to the database and are unaffected.

**Verified:**
- `tsc` is clean on `apps/dashboard`, and ESLint and Prettier are clean on every changed file.
- `apps/transaction` and `apps/settlement` show the same type errors with and without this change: `@nestjs/schedule` is missing from the local `node_modules` (it is declared in `package.json`, so `npm install` restores it), and `motionpay-qris.manual.controller.ts:108` has its own error.
- New specs, 47 tests:
  - `fee-split` (13);
  - `balance-movement` (7), each movement also run through the real `BalanceService.post()` validation;
  - `topup.service` (7);
  - `withdraw.service` (11);
  - `request-dto` (8), through the app's real validation pipe, including the frontend's current withdrawal body;
  - `transaction-wiring` (1), which compiles the two modules as the app wires them.
- The dashboard has 8 suites and 68 tests; with `libs/balance` and the disbursement specs, 11 suites and 99 tests, all passing.
- **Run live on 2026-11-30, against a real database: 61 of 61 checks passed.**
  - **The setup:**
    - the dashboard was built from this code (`nest build dashboard`) and run on the local Postgres and Redis containers;
    - it ran against a throwaway database, `b4b7_check`, built from every migration and the auth, config and transaction dev seeds;
    - approvals ran as an ADMIN registered for the run, not as the super admin.
  - **Checked, each against `BalanceSnapshot` read before and after:**
    - **Roles:** an AGENT or the super admin creating a top-up, an ADMIN creating a withdrawal, a MERCHANT approving, and an AGENT rejecting all get a 403.
    - **Top-up create:**
      - merchant2's fee was set through `POST merchant/:id/provider`: 1,000 internal plus 0.5% to agents;
      - a 100,000 top-up came out at a net of 98,500, with the agent cut split 50 / 300 / 150 (10 / 60 / 30%);
      - no balance moved on create;
      - a number for `nominal`, and merchant4, which has no fee, each get a 422.
    - **Approve:** it credits exactly those amounts. Two approvals sent at the same instant got one 201 and one 409, and credited once.
    - **Reject:** CANCELLED, with nothing moved. An odd amount, 12,345.67, adds back to the cent.
    - **Withdrawal create:** 50,000 reserves 51,900 (1,200 provider, 600 internal, 100 agent), routed to MOTIONPAY.
    - **Withdrawal outcomes:**
      - a rejection returns the reservation;
      - a `MANUAL` approval takes it out of RESERVED and credits the house 600 and the agents 10 / 60 / 30;
      - `API` gets a 422 and leaves the withdrawal PENDING;
      - a second approval gets a 409.
    - **Short of AVAILABLE:**
      - a 422, with no row written and nothing moved;
      - an agent holding 1,180 sent two USDT withdrawals of 1,000 at the same instant: one reserved and one was refused.
    - **Bad bodies:** the frontend's current withdrawal body, a USDT withdrawal with a bank code, an e-wallet or unknown bank, and a malformed account number each get a 422 naming the field.
    - **Lists:**
      - merchant2 sees only its own top-ups;
      - agent3 sees its own withdrawals and merchant2's;
      - merchant4 sees neither.
    - **Ledger:**
      - every snapshot equals the sum of its entries, and none is negative;
      - `GET balance/merchant/:id` matches the database;
      - there is an audit row per action, and the entries are attributed to the admin.
    - **Regression:** 30 existing GET routes, called as the super admin, a merchant and an agent, still answer 200.
    - **Server log:** no 5xx and no crash.
  - **Also confirmed:**
    - the transaction dev seed posts its fixtures through `BalanceService` with `apps/transaction`'s own client, so the `libs/balance` type change holds for the existing callers at runtime, not only at compile time;
    - `totalFeeCut` is too large, as raised above: the first top-up showed 100,000.00 for 1,500.00 of fees.
  - **For anyone running it locally:** `superadmin@pg.id` and `agentinternal@pg.id` are created with no password. Their first login uses `INITIAL_SUPER_ADMIN_PASSWORD` or `INITIAL_AGENT_INTERNAL_PASSWORD` from the dashboard's environment (`named-principals.md`). `.env.example` has both keys, but a personal `apps/dashboard/.env.local` copied from an older example may not, so add them there before signing in on a fresh database.
  - **No UAT spec was added.** `merchant-onboard.spec.ts` asserts merchant4 has no fee rows, so the fee setup a top-up needs would collide with it.

---
