## Update — 2026-12-01 backend: change password and edit profile (B11)

This is B11, the next task in [new-task-backend.md](../../new-task-backend.md). The two self-service routes My Profile already calls (rows 65–66) now exist, which settles D36. I checked them against the frontend's form and mock at `c570928`. The frontend already sends the right bodies, so the forms work as they are.

**What each route does now:**

| Route | Roles | Effect |
|---|---|---|
| `PATCH user/profile` | `DASHBOARD_ROLES` | Sets the caller's own login email and display name. Answers the saved `ProfileDto`, the shape `GET user/profile` returns |
| `POST user/change-password` | `DASHBOARD_ROLES` | Sets the caller's own password, given the current one. Answers `ResponseDto<null>` with status `UPDATED`, and HTTP 201 as the other POST actions do |

Both act on the caller's own rows, taken from the token. Neither takes an id.

**The contract, as built:**

`PATCH user/profile`: `{ "name": "Toko Contoh", "email": "toko@contoh.id" }`
- `name`: not empty, at most 100 characters. It goes to `AdminDetail.fullname` for SUPER_ADMIN and ADMIN, to `AgentDetail.fullname` for AGENT, and to `MerchantDetail.businessName` for MERCHANT.
- `email`: a valid address, at most 255 characters. It is written only when it changed. A name-only save still sends the unchanged email, and works.
- An email another user holds is a 422 with `fields: { email: "email is already registered" }`, the message registration gives. Deleted users count too, because the unique index covers them. If two saves race for one address, the index answers 409.
- Any other field in the body is dropped. Phone, address and bank details stay on the admin routes.
- The JWT carries no email, so the session survives an email change. The next sign-in uses the new email.

`POST user/change-password`: `{ "currentPassword": "…", "newPassword": "…" }`
- A wrong `currentPassword` is a **422** with `fields: { currentPassword: "currentPassword does not match" }`. It is never a 401, which the frontend's ky hook would turn into a logout.
- `newPassword` needs **16 characters for SUPER_ADMIN and ADMIN, and 8 for AGENT and MERCHANT.** A shorter one is a 422 on `newPassword`, for example "newPassword must be longer than or equal to 16 characters".
- Tokens already issued stay valid until they expire, because the JWT has no password version to revoke them by.

**Where this differs from D36's write-up:**
- **ADMIN needs 16, as SUPER_ADMIN does.** D36 asked for "16, at least for SUPER_ADMIN". `CreateAdminDto` already creates admins at 16, so allowing 8 would let an admin drop below the bar they were created at. AGENT and MERCHANT keep 8, their registration minimum.
- **A named principal still on its provisioning password gets a 409.** Its row holds `UNSET_PASSWORD`, which can't be verified, and `named-principals.md` keeps the provisioning path apart from every other one. The message points to `POST super-admin/reset-password`, as the warning at its sign-in already does. SUPER_ADMIN resets its own password there; `agentinternal` needs the SUPER_ADMIN to reset it.
- **A password changed in between is a 409.** The new hash is written only over the hash that was checked. Say a SUPER_ADMIN reset lands while someone else is changing the same password with the old one: the reset is not overwritten.

**What the frontend does with this:**
- **No change is needed for the forms to work.** Both bodies and both answers match what `src/api/user.api.ts` and `fake/profile.fake.ts` already use.
- **Optional H becomes 16 for SUPER_ADMIN and ADMIN.** Until it lands, an admin who types 8 to 15 characters gets the 422 on `newPassword` as an error toast.
- **The mock still accepts any current password.** Under D36's 2026-11-29 note, it was to reject a wrong one with the 422 above.
- **The two 409s** show as ordinary error toasts through the existing hook, with the message text.

**Tests:**
- `apps/dashboard/src/modules/user/user-profile.service.spec.ts` has 19 tests, using real argon2 hashes and the app's real validation pipe. They cover:
  - each role's minimum;
  - the 422s and the 409s;
  - a name-only save;
  - an email held by a deleted user;
  - the saved profile being read from the primary.
- All 87 dashboard specs pass, including `roles-coverage.spec.ts`, and `tsc` and ESLint are clean.
- **Not done:** a live run against a database, as B4–B7 had. Docker wasn't running on 2026-12-01.

**The API picture now:**

| | Count |
|---|---|
| Frontend calls to the backend | 66 |
| ✅ Route exists and works | 55 |
| 🟡 Stub: answers success, does nothing | 7 (rows 42–48: B8, B9) |
| ❌ No route | 4 (reconciliation, out of scope per D5) |
| Backend route nothing calls | 1 (`GET merchant/:merchantId/interval`) |

**Not compared in this pass:** the frontend's three commits after `9d15eaf` (`59fbea8`, `27435c2`, `c570928`). By their messages they answer its To do #1–#3. The next comparison checks them against B4–B7.

**Also updated with this block:**
- in this doc: §2.9 rows 65–66, D9's role table, §5 (D36 moved to Settled), D36's write-up, and §7's module checklist;
- in `new-task-backend.md`: the header, Progress, Summary, B11 and Appendix A.

---
