## Update — 2026-12-06 security check of login and sessions (frontend side)

The frontend removed its login form's password pattern on 2026-12-06: it capped passwords at 16 characters, though SUPER_ADMIN and ADMIN need at least 16 (B11), and refused `=`, which the frontend's own generator uses. That raised the question whether anything else stood between a caller and the database, so the login path was read end to end on `dev` (`2baea7a`). Browser checks never protect the API: anyone can post to `/login` directly.

**Sound, nothing to do:**
- **SQL injection:** `AuthService.validateUser` reads the user through Prisma, which binds values as parameters. No app code builds raw SQL; the only `$queryRawUnsafe` is Terminus's fixed `SELECT 1`.
- **Query-operator injection:** `passport-local`'s `lookup` returns `null` for an object or array, so `{"email": {"contains": "a"}}` is a 400 "Missing credentials" and never reaches Prisma.
- **Passwords:** argon2 verifies any string safely, and the body is capped at 100 KB.
- **Answers and logs:** a wrong email and a wrong password both answer "Invalid email or password"; unknown errors answer a generic 500 (`AllExceptionsFilter`); `secretEquals` compares the provisioning password in constant time; `pino-http` logs method and URL only, and production redacts `authorization`.

**Gaps, now D37 and B32:**

| # | Gap | Where |
|---|---|---|
| 1 | No per-account login limit. The ingress caps 20 requests a second per IP (`throttler.md` §2): about 72,000 guesses an hour from one IP, and each one on a real email costs an argon2 run | `POST login` |
| 2 | Tokens can't be revoked: 12 hours, and `JwtStrategy.validate` doesn't read the user, so a deleted account, a changed or reset password, and a logout leave it working | `auth/strategy/jwt.strategy.ts` |
| 3 | An unknown email answers at once, a known one after argon2: the timing reveals which emails have accounts | `AuthService.validateUser` |
| 4 | `passport-local` also reads credentials from `req.query`, and URLs are logged; a non-string `email` reaches Prisma and answers 500 (D7) | `auth/strategy/local.strategy.ts` |
| 5 | Swagger is public in production at `/swag-rwz` | `main.ts` |
| 6 | `GET permissions` and `/:id` are still open to every role. Unblocked: the frontend calls `permissions/me` since 2026-12-04 (D8) | `permission.controller.ts` |

**The frontend's share was security headers in its `nginx.conf`, and it shipped them the same day** (`47f989f`): a Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, a Referrer-Policy and HSTS on every response, from an `nginx-security-headers.conf` both `location` blocks `include`, checked against real nginx serving a build. The token sits in `localStorage`, so that CSP is its guard against XSS until gap 2 is closed. It found no XSS sink: no `dangerouslySetInnerHTML`, and the only `innerHTML` writes a fixed loading animation. **What it still owes is one call,** `POST logout`, once gap 2 gives it something to call.

---
