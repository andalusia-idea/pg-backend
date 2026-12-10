## Update — 2026-11-14 settlement-policy dates are whole seconds now

One behaviour correction to yesterday's endpoint, found by running the local
injection chain against a live stack for the first time.

Dates leave this API at **second precision** — `2026-11-14T23:28:56+07:00` —
but the default policy row created at registration was written straight off the
clock, milliseconds and all. Since `effectiveFrom` is part of that table's key,
the value you were served was never quite the value stored: posting it back to
correct a merchant's starting terms missed by a fraction of a second, and the
server superseded instead of correcting, leaving two rows where you expected
one.

**For the frontend: keep doing the obvious thing** — send back the exact
`effectiveFrom` string the GET gave you. That now works. For merchants
registered **before today** it still supersedes, so an edit to their starting
terms leaves a `'*'` row whose `effectiveFrom` and `effectiveTo` are in the same
second. Harmless — newest row still wins and the merchant settles on the terms
you entered — but it will look odd in a history listing. **D32** has the table
of which rows are affected.

Fixed in `bcb6f06` with `DateHelper.nowAtApiPrecision()`. Rows written before it
keep their milliseconds; nothing backfills them.

---
