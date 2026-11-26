# SBI (PT Smart Biller Indonesia) — Open-Denom E-Wallet Payout Upstream

Payout rail, and a narrow one: **e-wallet top-ups at a free amount, nothing
else.** SBI is a biller aggregator — its catalogue is airtime, PPOB bills and
taxes — and the wallet products sit inside that catalogue rather than on a
transfer API. Sibling of [motionpay.md](motionpay.md) and
[jatelindo.md](jatelindo.md); unlike either, this provider has **no structured
response at all** on the integration mode we use.

Sources, all cross-checked on 2026-11-26:

- `DOKUMEN TEKNIS SMARTBILLER_v2_141026.docx.pdf` — the spec, 17 pages. Text
  extracted with `pdfplumber`; page references below are the document's own.
- `SISTEM R1.postman_collection.json` — the collection, and the only place some
  response shapes appear at all.
- Account and credentials: `notes SBI.txt`.

All three are in `C:\le\andalusia\sbi`, outside this repository.

> **Credentials are currently staged into `apps/transaction/.env.example`.**
> That file is tracked, unlike `.env.local` and `.env.test`. They are not in
> committed history yet. See §8.

---

## 1. Overview

### Scope

| | |
|---|---|
| Direction | Payout only |
| Methods | `TRANSFEREWALLET_DANA`, `TRANSFEREWALLET_OVO`, `TRANSFEREWALLET_SHOPEEPAY` |
| Amount | Open denom — any amount, which is the whole reason we are here |
| Not supported | GoPay (§3), bank transfer, any pay-in |
| Settlement | None. `apps/settlement` never touches `DisbursementTransaction`, so SBI needs no `UpstreamSettlementWindow` row |

### Integration modes

The document offers four ways in (p. 2): Jabber, Telegram/WhatsApp, HTTP-GET and
a JSON API. The last two each come in signed and unsigned variants, so there are
really six, and the collection is organised that way: `HTTP-GET`, `API`,
`HTTP-GET SIGN`, `API SIGN`.

**We use `HTTP-GET SIGN`**, confirmed with SBI as supported for open denom. The
consequence to understand before reading anything else:

- The **request** is a query string.
- The **response** is one line of `text/plain` — a sentence, not a document.
- The **callback** is a GET query string carrying no status field.

The `API SIGN` mode returns real JSON with a numeric `status` and a
`status_label`, and its callback posts that same object. If we ever move, the
parsing in `sbi.constant.ts` becomes dead and the callback needs a second
handler — the two payloads share no field names.

### Hosts

```
https://ws.smartbiller.co.id/V1     preferred
http://ws2.smartbiller.co.id/V1     plain HTTP fallback (p. 5)
```

The document recommends the first and offers the second "if HTTPS is not
possible". It should never be needed: `pin` and `password` are inside the
signature rather than on the wire under SIGN mode, but the amount is not signed
(§2), so plain HTTP would make it tamperable.

Every endpoint is a `GET`. There is no login, no token and no session.

---

## 2. Authentication

### The signature

Per p. 4, rendered from the document's PHP:

```
sign = base64url( sha1_raw( 'R-ONE|' + memberId + '|' + product + '|' + dest
                            + '|' + refID + '|' + pin + '|' + password ) )
```

`base64url` here means standard base64 with `=` right-trimmed, `+` → `-` and
`/` → `_`. A raw SHA-1 digest is 20 bytes, so the result is always **27
characters** — which matches every sample.

Implemented in `SbiAuthService.buildSignature`. The explicit replaces are kept
over `digest('base64url')` because they are what the document literally says,
and this is the one function nobody can debug from a log.

The `API SIGN` variant uses the same formula with that mode's field names
(`product_code`, `customer_id`, `ref_1`).

### What is not signed

**The amount.** There is no slot for it. On a fixed-denom product that is
harmless, but open denom carries the rupiah figure in `qty` (§5), so the single
field that decides how much money moves sits outside the signature. HTTPS covers
the wire; nothing covers replay with a different `qty`. Raised as §9 Q2.

Pinned as a test in `sbi.auth.service.spec.ts`, because the natural instinct is
to "fix" this by adding `qty` to the hash — which would fail every request.

### The balance signature is an assumption

`/http-get/balance` takes no product, destination or reference, and SBI publishes
only the one formula. `SbiAuthService.buildBalanceSignature` fills all three
slots with empty strings, signing `R-ONE|memberId||||pin|password`.

The collection cannot settle it: **every request in it carries the same
placeholder `sign`**, so its balance entry proves nothing. Isolated in its own
method so a correction is one line. If balance is the only call returning
`RC:93`, this is why. §9 Q3.

---

## 3. Product codes

`SBI_PRODUCT_CODE` in `sbi.constant.ts`:

| Our `bankCode` | SBI `product` |
|---|---|
| `DANA` | `DANAD` |
| `SHOPEEPAY` | `SHOPEE` |
| `OVO` | `OVO` |
| `GOPAY` | **absent** |

Product codes are **per-member**, not global — the account's own price plan is
the authority, and it is linked from `notes SBI.txt`. Confirm all three before
production.

**GOPAY is absent rather than empty.** SBI carries no GoPay product, and an
empty string would render as `product=` in the URL *and* be signed as an empty
field — so the request would go out, come back `RC:97`, and read as an upstream
fault rather than a routing mistake of ours. An absent key is `undefined`, which
`SbiManualController` refuses before any money is reserved. Same reasoning as the
missing rows in `JATELINDO_CHANNEL`.

GoPay merchants must route to `JATELINDO` (channel 903) or `MOTIONPAY`.

---

## 4. Response codes

### The table

From pp. 8–9. `405`–`407` are SBI's own three-digit codes and have nothing to do
with HTTP status — the transport is always `200 text/plain`.

| RC | Meaning | Ours |
|---|---|---|
| `00` | Transaksi sukses | SUCCESS |
| `02` | Transaksi pending | PENDING |
| `05` | Periksa nomor tujuan anda | FAILED |
| `08` | Timeout dari biller | **PENDING** |
| `12` | Jumlah digit tidak valid | FAILED |
| `14` | Nomor tujuan salah | FAILED |
| `15` | Nomor meter / IDPEL salah | FAILED |
| `16` | Nomor meter / IDPEL diblokir | FAILED |
| `17` | Invalid amount | FAILED |
| `21` | QTY tidak sesuai ketentuan | FAILED |
| `22` | Bukan nomor orbit | FAILED |
| `23` | Produk tidak tersedia untuk nomor ini | FAILED |
| `24` | Nomor sudah tidak mendapatkan promo | FAILED |
| `25` | Nomor tujuan di luar zona | FAILED |
| `26` | Nomor tujuan tidak terbaca di BTS | FAILED |
| `27` | Nomor berada dalam masa tenggang | FAILED |
| `30` | Gagal dari biller | FAILED |
| `31` | Refund transaksi | FAILED — but see below |
| `47` | Kwh melebihi batas | FAILED |
| `53` | Transaksi melebihi limit | FAILED |
| `81` | Tagihan belum tersedia | FAILED |
| `83` | Jumlah digit nomor tujuan tidak sesuai | FAILED |
| `84` | Sedang proses cut off | FAILED |
| `85` | Mitra tidak aktif | FAILED · fault |
| `86` | Invalid parameter | FAILED · fault |
| `87` | Tidak mendapatkan route | FAILED · fault |
| `88` | Tagihan sudah terbayar | FAILED |
| `89` | Produk ini tidak ada di priceplan anda | FAILED · fault |
| `90` | Belum ada cek tagihan | FAILED |
| `91` | Invalid mitra | FAILED · fault |
| `92` | Invalid IP | FAILED · fault |
| `93` | Invalid signature | FAILED · fault |
| `94` | Duplicate reff ID | **PENDING** |
| `95` | Invalid ID | FAILED · fault |
| `96` | Saldo tidak cukup | FAILED · fault |
| `97` | Invalid product code | FAILED · fault |
| `98` | Sedang gangguan operator | **PENDING** |
| `99` | Gagal dari operator pusat | FAILED |
| `405` | Nomor tidak bisa ditopup biller | FAILED |
| `406` | Nomor tujuan diblacklist | FAILED |
| `407` | Ditolak karena masih ada transaksi pending | FAILED |

An **unrecognised** code is PENDING, not FAILED. `405`–`407` were plainly
appended to a two-digit scheme after the fact, so the next addition will be
whatever SBI chooses.

### The three deviations

SBI's document calls everything outside `00` and `02` "TRANSAKSI GAGAL". That
table is written for a prepaid reseller topping up airtime, where a wrong answer
costs a voucher. We are reserving a merchant's money against a wallet credit, so
the question Jatelindo's spec answers with its *Need Check Status* column has to
be asked of this table by us — SBI has no such column.

Three codes are SBI reporting that **it does not know**, not that the transfer
did not happen:

- **`08 Timeout dari biller`** — the biller never answered SBI. SBI cannot know
  whether the wallet was credited, so neither can we. This is Jatelindo's `E18`
  under a different name.
- **`94 Duplicate Reff ID`** — *we already sent this one.* `refID` is our
  `systemReference`, globally unique per payout, so a duplicate means an earlier
  attempt at this transfer reached SBI and we never learned its outcome. FAILED
  would release the reservation on a transfer that may well have paid out.
- **`98 Sedang gangguan operator`** — may be a refusal at the gate or a failure
  mid-flight; the wording does not say which.

`30` and `99` stay FAILED: those are positive statements of failure from the
biller and the central operator respectively.

**This mapping presumes a status checker exists.** Every PENDING is a merchant's
balance held in `RESERVED` until something resolves it. See §7.

### Integration faults

Marked `· fault` above and listed in `SBI_INTEGRATION_FAULT_CODES`. All release
the reservation safely — nothing moved — but the payout was never the problem. A
merchant told "your payout failed" when the cause is our signature, our IP or our
empty float has been told something untrue, and a cron feeding payouts into
`RC:93` will fail every one in turn. Worth a distinct alert.

`91 Invalid mitra` is the code this account returns today (§6).

### `RC:31` is a reversal, not a failure

Arriving while the row is still PENDING, `31` is a plain failure and the mapping
handles it. Arriving **after** the payout settled SUCCESS it is money moving
back — and `DisbursementWebhookService.handle` discards it silently, because a
terminal row ignores further callbacks by design.

There is no reversal path for a payout: `BalanceReasonEnum` has `PAYIN_REVERSED`
but no payout equivalent, so an SBI refund cannot be posted at all. Until that
exists it has to be reconciled by hand through `BalanceAdjustment`. Tracked in
`SBI_REVERSAL_CODES`.

---

## 5. Request and response shapes

### Open-denom transfer

```
GET /V1/http-get?product=DANAD&dest=0895393712855&refID=<systemReference>
                &memberID=<memberId>&qty=10000&sign=<sign>
```

**`qty` carries rupiah, not a quantity** (p. 6). `qty=50000` means fifty thousand
rupiah, not fifty thousand top-ups. The document also offers a workaround for
partners whose systems cannot send `qty` — appending it to the product code as
`SHO&qty=50000` — which we do not use.

Our `amount.value` is a `MoneyType`, built upstream with `toFixed(2)`, so it must
be converted: `SbiService.toWholeRupiah` **rejects** a fractional or non-positive
amount rather than rounding it. The reservation was taken for `netNominal`, and
sending a rounded figure would move a different amount from the one held with
nothing able to reconcile the two afterwards. `RC:17` and `RC:21` are the
rejections a free-amount rail will actually hit.

### The reply is a sentence

`content-type: text/plain`, one line, and the shape differs by outcome:

```
TRX T25.0895352090205 SUKSES, HRG:24493 SN: R240814.1900.210036. SALDO:640555995 REFID:703674299.
GAGAL, RC:14. TRX TP15.082236929165 KET:Nomor tujuan salah. SALDO:641093543 REFID:703674211.
```

**A success carries no RC at all** — it is identified by the word `SUKSES`. So
this cannot be driven off the code alone the way Jatelindo's can. `sbiMapperReply`
is code-first with a keyword fallback:

1. A recognised `RC:` is the authority.
2. An unrecognised `RC:` is PENDING.
3. No code and the reply says `SUKSES` — SUCCESS.
4. Anything else — a bare `GAGAL`, an empty body, a proxy's HTML error page, a
   line truncated mid-sentence — is **PENDING**. None of those say whether the
   wallet was credited.

The separator around `RC:` is spelled three different ways across SBI's own
material, all three pinned as tests:

| Source | Spelling |
|---|---|
| Postman collection | `RC : 96 ` |
| Document p. 10 | `RC:14.` |
| Live reply, 26 Oct 2026 | `RC:91 .TRX` |

Fields are read by `parseSbiReplyFields`, and a value runs **to the next label**,
never to the next period: `SN: R240814.1900.210036.` has a space after the colon,
two periods inside the value and one terminating it.

Labels: `HRG` (charged), `SN` (operator serial), `SALDO` (our float after),
`REFID` (our reference echoed), `KET` / `MSG` (reason), `Serverid` (SBI's id, on
PPOB replies), `IDPEL`, plus `DATA`, `Time`, `Tagihan`, `Admin`, `Total` as
boundaries. The label list has to stay complete, not merely sufficient — it is
the only boundary the format has.

### Transaction status

```
GET /V1/http-get?product=DANAD&dest=0895393712855&refID=<systemReference>
                &memberID=<memberId>&sign=<sign>
```

Keyed by **product + dest + refID**, not by the reference alone — the one
provider here where our own reference is not enough to ask the question. That is
what the optional `metadata` on `UpstreamTransferStatusRequestSchema` is for;
`SBI_STATUS_METADATA_KEY` names the two keys.

See §7 before calling this on a schedule.

### Balance

```
GET /V1/http-get/balance?memberID=<memberId>&sign=<sign>
```

Replies with a bare number, and it **may be negative** — SBI's own sample is
`-283695`, so they run a credit line rather than a prepaid float. Do not treat a
negative balance as a parse failure.

This is also the cheapest credential check: SBI has no login endpoint, so it is
the nearest equivalent to Jatelindo's, and the only call that proves the member
ID, PIN and password are accepted without moving money.

`parseSbiInteger` returns `null`, never `0`, when the reply is not a number. Zero
would read as "no float", which is exactly what causes `RC:96`, and a pre-flight
check believing it would refuse every payout.

### Callback

```
GET <our url>?product=&dest=&memberID=&qty=1&clientId=&serverId=&message=
```

- `clientId` — our `refID`. The only required field: without it there is no
  transaction to attach anything to.
- `serverId` — SBI's own transaction id.
- `message` — the reply sentence. **The only place the outcome appears.**

**There is no status field and no signature.** The outcome has to be parsed out
of prose, and the origin is the whole of the authentication. SBI publishes one
address for it — `103.177.144.188`, p. 4 — so unlike the other two providers this
allowlist can actually be filled in, and should be before real money moves.

`qty` and `dest` are echoes of what we sent — more than either other provider's
callback gives us. Both are kept as evidence; nothing currently corroborates
against them, which is a missed opportunity rather than a bug.

Everything else about the callback is unanswered: whether it is sent for wallet
products at all, what a PENDING one looks like, and what response SBI expects.
§9 Q1, Q4, Q5.

---

## 6. What is implemented, and what is not

### Correct

- The signature, per the document's formula, with the amount's absence pinned as
  a test
- `qty` as whole rupiah, rejecting fractional amounts rather than rounding them
- The full RC table as an exhaustive `satisfies Record<…>`, so a new code is a
  compile error rather than a silent default
- Reply parsing against all three `RC:` spellings and the periods-inside-`SN`
  case, from verbatim fixtures
- `createTransfer` **throwing** on a refusal rather than returning
  `status: FAILED` — the reservation is released on the caller's catch path only,
  so a returned FAILED writes the status and strands the money
- Transport failures wrapped as `UpstreamTransferException` with
  `outcomeUnknown` from `isUpstreamTransportFailure`, so a timed-out payout is
  never asserted as failed
- `providerReference` never empty — `DisbursementTransaction.providerReference`
  is `String? @unique` and Postgres treats `''` as a value, so the first payout
  would take it and every one after would collide
- Callback translation, origin allowlist, and the shared `DisbursementWebhookService`
- Manual endpoints for balance, status and a real payout, disabled in production

### Open

| Gap | Where |
|---|---|
| **No SBI branch in `DisbursementService.route()`** — a merchant routed here falls through to `No payout client for routed provider` | `disbursement.service.ts` |
| **`SBI_BASE_URL` is empty.** `getOrThrow` accepts `""`, so every call fails as a *transport* failure → `outcomeUnknown` → payout held PENDING for ever | §8 |
| **No status checker.** `transactionStatus` is reachable only from the manual controller, so `02`/`08`/`94`/`98` hold a reservation with nothing to release it | §7 |
| `RC:31` has no reversal path | §4 |
| Balance signature unverified | §2 |
| No `uat-local` fake, so nothing can be exercised without SBI's real host | `apps/uat-local` |
| Config rows — provider, routing, disbursement fee — not seeded | deliberate; dashboard-entered |
| `SBI_CALLBACK_ALLOWED_IPS` unset, so the callback accepts any origin | §8 |

---

## 7. Status resolution

**The riskiest part of this integration**, and the reason the status checker is
not behind a cron.

The document gives a status format for **Jabber only** (`CST.TUJUAN.PIN`, p. 3).
For HTTP-GET there is none. The collection's `CHECK STATUS` entry is the same
`/http-get` path as a top-up, with the same `product`, `dest` and `refID` — the
only difference being that `qty` is absent.

So what separates "tell me about this payout" from "send this payout" is a
missing parameter. If SBI defaults a missing `qty` rather than treating the call
as an enquiry, a status check sends a transaction. What stands between that and a
double payment is `RC:94 Duplicate Reff ID` — which is the second reason `94`
maps to PENDING.

That is a guard, not a design. The collection's sample also uses `product=PLN`, a
bill rather than a wallet, so the open-denom case is doubly unverified.

Until §9 Q1 is answered: safe to call by hand on a payout already known to be in
flight, not safe behind a poller.

The wider shape of this problem — a provider whose asynchronous outcomes need
polling, and where the payin-side settlement logic is not factored for a second
caller — is the same one `jatelindo.md` §7 describes.

---

## 8. Environment

```
SBI_BASE_URL=
SBI_MEMBER_ID=
SBI_PIN=
SBI_PASSWORD=
SBI_TIMEOUT_MS=15000
SBI_CALLBACK_ALLOWED_IPS=103.177.144.188
```

`SBI_BASE_URL` must be the **versioned** origin — `https://ws.smartbiller.co.id/V1`
— because the endpoint constants are `/http-get` and `/http-get/balance`.

`SBI_CALLBACK_ALLOWED_IPS` is the only authentication the callback has. Empty
means allow-any, and `SbiCallbackService` warns on every callback while it stays
that way.

> Credentials for this account are in `C:\le\andalusia\sbi\notes SBI.txt`, which
> also holds the dashboard login and a Google Authenticator seed. They belong in
> `.env.local` only. At the time of writing they are **staged into the tracked
> `.env.example`** but not yet committed:
>
> ```
> git restore --staged --worktree apps/transaction/.env.example
> ```

---

## 9. Questions for SBI

1. **Is there an HTTP-GET transaction-status format?** If it really is the top-up
   URL minus `qty`, does a missing `qty` make it an enquiry, or does SBI default
   it and send a transaction? This gates the status checker entirely. (§7)
2. **Why is the amount outside the signature?** On an open-denom payout `qty` is
   the only field that decides how much money moves. Is there a signed variant
   that includes it? (§2)
3. **What is the signature formula for `/http-get/balance`**, which has no
   product, destination or reference? (§2)
4. **Does the callback carry an RC anywhere, or only prose in `message`?** And is
   it sent for wallet products at all, or only for the bill rails? (§5)
5. **Is the callback signed**, or is `103.177.144.188` the whole of it? What
   response does SBI expect — a status code, or a body? (§5)
6. **What does a `RC:02 PENDING` reply look like?** The code is in the table and
   there is not one example of it anywhere in 17 pages — neither a synchronous
   reply nor a callback. (§4)
7. Confirm `DANAD`, `SHOPEE` and `OVO` against this account's price plan, and
   whether GoPay is genuinely unavailable rather than merely unlisted. (§3)
8. **The live `RC:91 Invalid mitra`**: the request that produced it sent
   `memberID=C49153`, while the account notes say `C97935`. Confirm which member
   ID belongs to this account — and note the signature on that request cannot be
   reproduced from the documented formula with either ID and the credentials we
   hold, which suggests it was signed with a different PIN/password pair
   altogether.
