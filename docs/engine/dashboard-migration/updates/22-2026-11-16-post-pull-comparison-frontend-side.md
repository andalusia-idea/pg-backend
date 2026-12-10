## Update — 2026-11-16 post-pull comparison (frontend side)

Compared backend `apps/dashboard` + `docs/batch/*` + this doc at `b3a57bc` (21 commits past `28aa7ec`) against frontend `0ca459f`. The frontend has **no code change** since `bd0c56f`; `0ca459f` only updates `new-task.md`. Each backend change below was read in source, not only from its commit message.

| Backend commit | What it is | Frontend impact |
|---|---|---|
| `64bcbdb` | `POST` / `GET merchant/:merchantId/settlement-policy` (D32, rows 63–64), gated `@Roles(SUPER_ADMIN, ADMIN)` | **Frontend work — D33.** The policy tab's client was written against its own mock before the endpoint existed, and its write does not match the shipped contract |
| `bcb6f06` | The registration default policy row is written on a whole second | Nothing to build: send back the `effectiveFrom` string the GET gave you. Merchants registered before 2026-11-14 still supersede instead of correcting (D32's caveat) |
| `0eb0865` | Doc: that caveat, in D32 | — |
| `4d1a0f8` | `uat-local` steps 04–05, **plus** `bankCode` added to `ProfileAgentDetailDto` / `ProfileMerchantDetailDto`. The profile DTO is an allowlist (`DtoHelper.assign`), so the column was not served before | Additive. The frontend's matching types in `src/api/user.type.ts` lack it; add it when a screen needs it. Row 4 |
| `e383917` | `docs/batch/settlement-policy-explained.md` §10/§12/§14 brought back to the code | **Matters for the optional settlement-window screen (row 61).** Settlement resolves a window by **payment method alone**, so a method with more than one in-force window is skipped by the enqueuer and cannot settle under `FOLLOW_UPSTREAM` today — Teleanjar's `BATCH_1`/`BATCH_2` pair on `TRANSFERBANK` is exactly that case |
| `2af49cb` | What the first live run of the inject chain found | No contract change. Confirms that `registerMerchant` gives every agent-registered merchant a **0%** shareholder row for the registering agent (pre-existing since `f25343c`); see the D33 notes |
| `440e28f`, `78a615e`, `931500e`, `0b8a89a`, `83a86fb`, `1ea0978`, `ea13f4c`, `bc17567`, `4700e23`, `46df966`, `58e041b`, `b3a57bc`, two merges | `uat-local` harness and inject chain | — |
| `f0986ec` | Doc: the 2026-11-11 frontend-side blocks, committed | — |

**New finding (D33): the frontend's settlement-policy client predates D32.** URLs and the GET envelope already match. The write does not:

- the POST sends **one object** where the route takes an array;
- it has no `businessDaysOnly` and no `effectiveFrom`, both of which are required;
- there is no way to correct a row in place.

Separately, the tab is shown to `MERCHANT`, which the new `@Roles()` now refuses with a 403. Against the real API the first save fails as a 422 **with an empty field map**, so the toast does not say what is wrong. It is frontend-only to fix; see D33, which also carries two backend questions: should merchants read their own terms, and how does a mistaken future-dated policy get removed?

**Re-checked, unchanged since the last pass:**

- D29 part 1: `password: "password123"` is still in both `createAgent()` and `createMerchant()`.
- Withdrawal create still sends `withdrawMethod`, and approve/reject are still stubs (D21).
- None of the five §2.7 screens has been started.
- D31's "clear to none" question is still unanswered.

---
