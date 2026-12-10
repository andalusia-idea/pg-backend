# Dashboard App — Migration Plan

**Branch**: `dashboard` · **Status**: in progress · **Scope**: port every endpoint the PG-Dashboard frontend actually calls into `apps/dashboard`, keeping the legacy style (Express, class-validator, class-transformer) rather than refactoring to the Fastify/TypeBox stack used by the transactional apps.

Source of truth for "what to migrate" is the frontend's own API client layer at `C:\Users\USER\Documents\programming_folder\web dev\PG-Dashboard\src\api\*.api.ts` — if the frontend doesn't call it, it isn't in scope.

---

<!-- split-index: the sections below moved into the files listed here -->

## Contents

Split on 2026-12-10: this file had grown past 40 KB. The text is unchanged — every section
below sits verbatim in its own part under [`dashboard-migration/`](dashboard-migration/), in the order it
appeared here. Section numbers, decision IDs and task IDs are untouched.

  - [Update — 2026-12-06 full comparison (frontend side)](dashboard-migration/updates/01-2026-12-06-full-comparison-frontend-side.md)
  - [Update — 2026-12-06 security check of login and sessions (frontend side)](dashboard-migration/updates/02-2026-12-06-security-check-of-login-and-sessions.md)
  - [Update — 2026-12-03 backend (fifth change): Settle and Resend Callback are built (B8, B9 restored)](dashboard-migration/updates/03-2026-12-03-backend-fifth-change-settle-and-resend.md)
  - [Update — 2026-12-03 post-push comparison (frontend side)](dashboard-migration/updates/04-2026-12-03-post-push-comparison-frontend-side.md)
  - [Update — 2026-12-03 backend (fourth change): a `'*'` run leaves a method's own policy alone (B14, held for review)](dashboard-migration/updates/05-2026-12-03-backend-fourth-change-a-run-leaves-a.md)
  - [Update — 2026-12-03 backend (third change): settlement run and batch history (B18)](dashboard-migration/updates/06-2026-12-03-backend-third-change-settlement-run-and.md)
  - [Update — 2026-12-03 backend (second change): B30's small fixes with no decision in them](dashboard-migration/updates/07-2026-12-03-backend-second-change-b30-s-small-fixes.md)
  - [Update — 2026-12-03 backend: small routes and guards (B26, B25, B24, B17)](dashboard-migration/updates/08-2026-12-03-backend-small-routes-and-guards-b26-b25.md)
  - [Update — 2026-12-02 backend (second change): resolve a stuck payout, and list them (B10, items 2 and 3)](dashboard-migration/updates/09-2026-12-02-backend-second-change-resolve-a-stuck.md)
  - [Update — 2026-12-02 backend: manual balance adjustment (B12)](dashboard-migration/updates/10-2026-12-02-backend-manual-balance-adjustment-b12.md)
  - [Update — 2026-12-01 backend: the stubbed admin actions are decided (B8, B9)](dashboard-migration/updates/11-2026-12-01-backend-the-stubbed-admin-actions-are.md)
  - [Update — 2026-12-01 backend: change password and edit profile (B11)](dashboard-migration/updates/12-2026-12-01-backend-change-password-and-edit-profile.md)
  - [Update — 2026-11-30 post-push comparison (frontend side)](dashboard-migration/updates/13-2026-11-30-post-push-comparison-frontend-side.md)
  - [Update — 2026-11-30 backend (second change): top-ups and withdrawals write for real](dashboard-migration/updates/14-2026-11-30-backend-second-change-top-ups-and.md)
  - [Update — 2026-11-30 backend: every route has a role list, and every read is scoped to the caller](dashboard-migration/updates/15-2026-11-30-backend-every-route-has-a-role-list-and.md)
  - [Update — 2026-11-29 post-pull comparison (frontend side)](dashboard-migration/updates/16-2026-11-29-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-24 frontend-initiated: merchant registration opens to ADMIN/SUPER_ADMIN, plus two new self-service endpoints](dashboard-migration/updates/17-2026-11-24-frontend-initiated-merchant-registration.md)
  - [Update — 2026-11-23 post-pull comparison (frontend side)](dashboard-migration/updates/18-2026-11-23-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-20 post-push comparison (frontend side)](dashboard-migration/updates/19-2026-11-20-post-push-comparison-frontend-side.md)
  - [Update — 2026-11-19 post-pull comparison (frontend side)](dashboard-migration/updates/20-2026-11-19-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-16 frontend fix (second pass, same day)](dashboard-migration/updates/21-2026-11-16-frontend-fix-second-pass-same-day.md)
  - [Update — 2026-11-16 post-pull comparison (frontend side)](dashboard-migration/updates/22-2026-11-16-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-14 settlement-policy dates are whole seconds now](dashboard-migration/updates/23-2026-11-14-settlement-policy-dates-are-whole.md)
  - [Update — 2026-11-13 the settlement-policy controller, and where it lives](dashboard-migration/updates/24-2026-11-13-the-settlement-policy-controller-and.md)
  - [Update — 2026-11-11 frontend fix `bd0c56f` (second pass, same day)](dashboard-migration/updates/25-2026-11-11-frontend-fix-bd0c56f-second-pass-same.md)
  - [Update — 2026-11-11 post-pull comparison (frontend side)](dashboard-migration/updates/26-2026-11-11-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-10 frontend push comparison (frontend side)](dashboard-migration/updates/27-2026-11-10-frontend-push-comparison-frontend-side.md)
  - [Update — 2026-11-09 post-pull comparison (frontend side)](dashboard-migration/updates/28-2026-11-09-post-pull-comparison-frontend-side.md)
  - [Update — 2026-11-09 the settlement-window fix, and a provider can be created in production](dashboard-migration/updates/29-2026-11-09-the-settlement-window-fix-and-a-provider.md)
  - [Update — 2026-11-06 base fee and settlement-window APIs, and the config seed loses its engine tier](dashboard-migration/updates/30-2026-11-06-base-fee-and-settlement-window-apis-and.md)
  - [Update — 2026-11-05 frontend push (second pass, same day)](dashboard-migration/updates/31-2026-11-05-frontend-push-second-pass-same-day.md)
  - [Update — 2026-11-05 post-pull comparison](dashboard-migration/updates/32-2026-11-05-post-pull-comparison.md)
  - [Update — 2026-11-02 post-pull comparison](dashboard-migration/updates/33-2026-11-02-post-pull-comparison.md)
  - [Update — 2026-10-27 frontend task 8 complete](dashboard-migration/updates/34-2026-10-27-frontend-task-8-complete.md)
  - [Update — 2026-10-26 post-pull comparison](dashboard-migration/updates/35-2026-10-26-post-pull-comparison.md)
- [1. Ground rules](dashboard-migration/01-ground-rules.md)
- [2. Endpoint inventory](dashboard-migration/02-endpoint-inventory/00-overview.md)
  - [2.1 From auth-service → `modules/`](dashboard-migration/02-endpoint-inventory/2-1-auth-service.md)
  - [2.2 From config-service](dashboard-migration/02-endpoint-inventory/2-config-service.md)
  - [2.3 From transaction-service](dashboard-migration/02-endpoint-inventory/2-3-transaction-service.md)
  - [2.4 From settlerecon-service](dashboard-migration/02-endpoint-inventory/2-4-settlerecon-service.md)
  - [2.5 Not migrated](dashboard-migration/02-endpoint-inventory/2-5-not-migrated.md)
  - [2.6 Revised totals](dashboard-migration/02-endpoint-inventory/2-6-revised-totals.md)
  - [2.7 Backend-first: super-admin routes](dashboard-migration/02-endpoint-inventory/2-7-super-admin-routes.md)
  - [2.8 Backend-first: merchant settlement policy](dashboard-migration/02-endpoint-inventory/2-8-merchant-settlement-policy.md)
  - [2.9 Frontend-first: self-service profile and password change](dashboard-migration/02-endpoint-inventory/2-9-self-service-profile.md)
- [3. Module plan](dashboard-migration/03-module-plan.md)
- [4. DTO conventions](dashboard-migration/04-dto-conventions.md)
- [5. Decisions](dashboard-migration/05-decisions/00-open-and-settled.md) — the Open and Settled tables
  - [D1 – D16](dashboard-migration/05-decisions/d1-d16.md) — includes D10.1
  - [D17 – D21](dashboard-migration/05-decisions/d17-d21.md)
  - [D22 – D23](dashboard-migration/05-decisions/d22-d23.md)
  - [D24 – D25](dashboard-migration/05-decisions/d24-d25.md)
  - [D27, “Retiring one”, D26, D28 – D31](dashboard-migration/05-decisions/d26-d31.md) — the file's own order; D27 precedes D26 here
  - [D32 – D34](dashboard-migration/05-decisions/d32-d34.md)
  - [D35 – D37](dashboard-migration/05-decisions/d35-d37.md)
- [6. Deliberate deviations from legacy](dashboard-migration/06-deliberate-deviations.md)
- [7. Progress](dashboard-migration/07-progress.md)
- [8. Seeding](dashboard-migration/08-seeding.md)
