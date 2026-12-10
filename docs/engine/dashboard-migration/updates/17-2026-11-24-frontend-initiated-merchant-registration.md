## Update — 2026-11-24 frontend-initiated: merchant registration opens to ADMIN/SUPER_ADMIN, plus two new self-service endpoints

Frontend-initiated, not a backend pull: three decisions made on the frontend side this pass, two of which need one thing each from you. Read in source: `auth.constant.ts` (`MERCHANT_REGISTRAR_ROLES`), `roles.guard.ts`, `user.controller.ts`/`user.service.ts` (`registerMerchant`), `named-principals.md` §7.

**1. Merchant registration moves from AGENT-only to ADMIN/SUPER_ADMIN-only (D29, part 3 - new).**
- Decision: agents no longer register merchants; ADMIN and SUPER_ADMIN do, from the dashboard's own Create Merchant screen (`/acc-management/create-merchant`, now gated `["SUPER_ADMIN", "ADMIN"]`, was `["AGENT"]`).
- **SUPER_ADMIN needs nothing from you.** It already reaches `registerMerchant` - `RolesGuard` lets it through any `@Roles()` as a wildcard (`roles.guard.ts:39`), and `registrarIsAgent` already degrades gracefully for a non-agent caller (no `AgentShareholder` row, no FK violation on `agentId`). Same shape as the SUPER_ADMIN-registered merchant D31's side question already describes ("has none").
- **Plain ADMIN does.** `MERCHANT_REGISTRAR_ROLES` is `[ROLE.AGENT]` only, and ADMIN gets no wildcard, so it gets a 403 today. **Needed: add `ROLE.ADMIN` to `MERCHANT_REGISTRAR_ROLES`.** Nothing else - `registrarIsAgent`'s existing check already covers an ADMIN caller the same way it covers SUPER_ADMIN.
- This also answers the question `named-principals.md` §7 raised and left open: "Decide whether SUPER_ADMIN belongs in `MERCHANT_REGISTRAR_ROLES` before turning it on." Decided: yes, and ADMIN too.

**2. D29's password question is answered: (a) admin-entered, with a (b)-style generate button - needs nothing from you (D29, part 1 - closed).**
- `createAgent()` and `createMerchant()` now send a real `password` (both hardcoded `"password123"` before). The create-agent/create-merchant forms have a password field the admin can type into or fill with a client-generated one; nothing is sent anywhere until submit. Still `@MinLength(8)`, matching both DTOs unchanged.
- After a successful create, a modal shows the new account's email and password once, for the admin to copy, and warns it won't be shown again.

**3. Two endpoints the frontend now calls against its own mock, and needs for real (rows 65-66, new; D36).**
- `named-principals.md` §7: "The password-change API is still needed: 'change my own password' requiring the current one... There is no password endpoint in the dashboard today." This is that endpoint, plus a matching self-service profile-edit one - both scoped to the caller's own row.
- See §2.9 and D36 for the full shapes.

> *2026-11-29: checked against the code. Three corrections apply: `MERCHANT_REGISTRAR_ROLES` should drop AGENT if agents no longer register; a wrong current password should be a 422, not a 401; and the profile update can't reuse `@EmailUnique()` as-is, and the self-service minimum should be 16 for SUPER_ADMIN. See the 2026-11-29 block.*

---
