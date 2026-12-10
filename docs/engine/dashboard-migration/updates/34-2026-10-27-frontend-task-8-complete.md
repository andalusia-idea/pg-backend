## Update — 2026-10-27 frontend task 8 complete

The frontend has now completed the requested transaction read-model follow-up against the current `apps/dashboard` DTOs:

- **8a / D18:** the internal balance provider filter is hidden, the `providerName` query parameter was removed from the balance API/query hook, and the provider dropdown lookup wiring was removed. The endpoint is house-wide and does not accept provider filtering.
- **8b:** purchase, top-up, disbursement, withdrawal, and settlement response types now follow their backend DTOs. Transaction and settlement tables/exports no longer reference `reconciliationAt`; metadata is not rendered in transaction UI. Metadata remains in response types only for backend DTOs that still return it. Withdrawal reads now use `paymentMethodName`, `accountHolderName`, `accountNumber`, and `bankCode`.
- **D18 is closed for this frontend cleanup.** Withdrawal create/approval request behavior remains a separate contract item and is not implied by the read DTO alignment.

The 2026-10-27 entry is historical; use the 2026-11-02 status above and `PG-Dashboard/new-task.md` for current work.

---
