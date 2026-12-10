## Update — 2026-12-01 backend: the stubbed admin actions are decided (B8, B9)

> **Corrected 2026-12-03: Settle (row 48) and both Resend Callbacks (rows 42, 45) are restored and built.** Removing them was wrong: the frontend was never asked, and it wants both actions. See the 2026-12-03 (fifth change) block at the top. What this block says about Notify Merchant and Refresh Status still holds; its "Removed" rows and its steps 1 and 2 for the frontend are history.

This covers B8 and B9 of [new-task-backend.md](../../new-task-backend.md). Until now, seven admin actions answered success and did nothing (rows 42–48). Each one is now built, removed, or refused with a clear error:

| Row | Route | Decision | Answers now |
|---|---|---|---|
| 44 | `POST transactions/purchase/notify-merchant` | Built | Re-sends a paid purchase's payin notification |
| 47 | `POST transactions/disbursement/notify-merchant` | Built | Re-sends a final payout's notification |
| 43 | `POST transactions/purchase/refresh-status` | Kept, to be built with B10 | 422 `NOT_IMPLEMENTED` |
| 46 | `POST transactions/disbursement/refresh-status` | Kept, to be built with B10 | 422 `NOT_IMPLEMENTED` |
| 42 | `POST transactions/purchase/resend-callback` | Removed | 404 |
| 45 | `POST transactions/disbursement/resend-callback` | Removed | 404 |
| 48 | `POST settlement/settle` | Removed | 404 |

All of them stay `TRANSACTION_OPERATOR_ROLES` (SUPER_ADMIN, ADMIN). Checked against the frontend's buttons at `c570928`.

**Notify merchant (rows 44, 47):**
- **The body is unchanged:** `{ "purchaseId": "42" }` or `{ "disbursementId": "42" }`.
  - The id is the row's numeric `id`, either as a string, which is what the frontend sends, or as a number.
  - Anything that isn't a whole number from 1 up is a 422.
- **Which rows:**
  - a purchase only when it is SUCCESS: a merchant is never notified of an expired or failed QR;
  - a disbursement once it is final: SUCCESS, FAILED, EXPIRED or CANCELLED;
  - any other status is a 409 that names it, and an unknown id is a 404.
- **What it sends:** the notification `apps/transaction` sent when the callback settled the row.
  - The body is built by the same function, now in `libs/microservice/src/merchant-webhook.ts`, which `apps/transaction` now uses as well.
  - It goes to the same URL, the merchant's `payinUrl` or `payoutUrl`.
  - It goes the same way: a plain JSON POST with no signature header and a 10-second timeout.
- **Answers:**
  - **200** with the message "Merchant notified", only when the merchant's endpoint answered 2xx;
  - **422 `WEBHOOK_URL_NOT_SET`** when the merchant has no URL of that kind. Nothing is sent;
  - **502 `MERCHANT_WEBHOOK_FAILED`** when the endpoint refused, didn't answer within 10 seconds, or couldn't be reached. The message says which, such as "…did not accept the notification: it answered HTTP 500".
- **Audit trail:** each attempt writes a `TransactionAudit` row.
  - Its `source` is `admin:notify-merchant`, or `admin:notify-merchant:failed`.
  - Both status columns hold the row's current status, since nothing changes.
  - `createdBy` is the admin.

**Refresh status (rows 43, 46): kept, but not built yet.** Its 422 says: "Refresh status is not available yet: checking a transaction with its provider is still to be built." Three things stand in the way:
- **It needs a status inquiry for each provider.** Those calls live in `apps/transaction`, behind the provider credentials. For payouts this is B10's item 1, and B10 now covers the purchase half too.
- **The dashboard calls no other service** (§1, "Inter-service calls: None"). Reaching those calls needs that rule changed, or a request that the transaction app picks up on its own.
- **`503a602` removed the provider re-read** from both webhook services. Bringing a provider read back is the backend dev's call.

**Removed (rows 42, 45, 48):**
- **Resend callback:**
  - The stored callback was never verified, so replaying it could only re-apply an unverified body.
  - A row that is already final ignores it anyway.
  - Refresh status is the real version of this action.
- **Settle:** `apps/settlement` settles automatically, at each boundary of the merchant's policy, and claims every purchase that is ripe by then. A hand-started run would change nothing for almost every row on the Unsettled tab.
  - A purchase that isn't ripe stays unsettled whatever run starts.
  - A ripe purchase goes at the next boundary, backlog included.
  - The rows that stay unsettled for good need their cause fixed: a missing fee breakdown, or no policy or window in force.
  - The engine never settles chosen rows. `GET settlement/settled` and `/unsettled` stay.

**What the frontend does with this:**
1. **Settle:** remove the per-row and bulk buttons on the Unsettled tab, and their warning toast. Keep the list. Also remove `settleUnsettledData`, its hook and its mock route.
2. **Resend Callback:** remove the buttons on Purchase and Disbursement, and `resendPurchaseCallback`, `resendDisbursementCallback`, their hooks and their mock routes.
3. **Refresh Status:** disable or hide the buttons until B10, as with "Approve via API". Today a click shows the 422's message as an error toast.
4. **Notify Merchant:**
   - show it only where the backend acts: Purchase rows that are SUCCESS, and Disbursement rows that aren't PENDING. It shows on every row today;
   - the success toast is now true;
   - the 409, 422 and 502 messages are written to be shown as they are;
   - give the mock the same rules.
5. **Types:** none change. `purchaseId` and `disbursementId` stay strings.

**`apps/transaction` changed as well:** its two webhook services now build the merchant notification with the shared builders. What a merchant receives is unchanged: a spec pins the builders to the inline code they replaced, and another checks them against `WebhookPayinSchema` and `WebhookPayoutSchema`.

**Noticed in passing, for the backend:**
- **Stale comments.** The comments on `PurchaseWebhookService.handle`, `DisbursementWebhookService.handle`, the MotionPay callback services and the callback controller still say the provider's status is re-read before anything is written. `503a602` removed that, as `docs/batch/settlement-explained.md` records. Only the IP allowlists stand in front of those writes now. I haven't changed those comments; they're outside this task.
- **Webhook URL validation.** `RegisterWebhookUrlDto`'s `@IsUrl()` accepts IP addresses, private ones included. A merchant can therefore point its webhook at an internal address. `apps/transaction` already posts there on every settlement, and the dashboard now does too when an admin re-sends. Restricting it to public `https` URLs is worth doing.
- **Unsigned notifications.** B9's plan assumed they were "signed as usual", but no merchant notification is signed today. Outbound signing is Step 13 of `docs/merchant/merchant-signature-implementation.md`, which is on hold. Both senders now share one builder, so the signature goes in one place when it lands.
- **Lint.** ESLint flags `askRetry` as unused in both webhook services. It has been unused since `503a602`.

**Tests:**
- `merchant-notification.service.spec.ts`, 8 tests against a real local HTTP server: delivered, refused, unreachable, timed out, and no URL;
- `notify-merchant.spec.ts`, 20 tests: the statuses, the bodies, refresh status's 422 and the ids;
- `libs/microservice/src/merchant-webhook.spec.ts`, 9 tests, and `apps/transaction/src/api-v1/merchant-webhook-body.spec.ts`, 2 tests;
- the wiring spec, which boots both modules.

All 789 tests in dashboard, libs, transaction, settlement and config pass, and the dashboard's `tsc` is clean. The 7 suites that fail without a running stack or the `@nestjs/schedule` package fail the same way without this change.

**Not done:** a live run against a database, because Docker wasn't running.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 57 |
| 🟡 Route exists, answers 422 until built | 2 (rows 43, 46: B10) |
| ❌ No route | 7: 4 reconciliation, out of scope per D5; rows 42, 45, 48, removed, until the frontend drops their buttons |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**Also updated with this block:**
- in this doc: rows 42–48, the §2 count note, D9's role table, and §7;
- in `new-task-backend.md`: the header, Progress, Summary, B2's role table, B8, B9, B10, Suggested order and Appendix A.

---
