# Upgrade plan: six roles, workflow and reporting

Plan for the "Hostel Help Desk — Complete System Upgrade" brief, based on the codebase as it stood on 2026-12-05. Status is tracked in [PROGRESS.md](PROGRESS.md), test coverage in [CHECKLIST.md](CHECKLIST.md).

## Starting point (audit)

- **Stack:** React 19 + Vite + Tailwind client; Express 5 (ESM) + Zod + `pg` (plain SQL) API; PostgreSQL with checksummed, numbered migrations; JWT access tokens + rotating refresh cookies; nodemailer with an outbox (`notification_deliveries`).
- **Roles before:** student, admin, staff. Lifecycle: submitted → reviewed → assigned → accepted → in_progress → completed → admin_review → resolved, plus rejected, cancelled and reopened.
- **Tokens before:** `HMD-YYYY-NNNNN`.
- **Gaps against the brief:**
  - No warden, estate manager or supervisor roles, and no scopes.
  - No departments or Food/Laundry modules.
  - No verified/closed statuses, and reopen cycles were not recorded separately.
  - Submission emails went to admins only.
  - No student lifecycle, complaint-limit monitoring or monthly reports.
- **Security findings:** `server/.env.example` contained real-looking SMTP credentials (replaced with placeholders), and SMTP user addresses were logged unmasked (now masked).

## Decisions

1. **Upgrade in place.** Keep the layered modules, the envelope, the workflow table and the outbox, and extend them. No new frameworks.
2. **One shared complaint console** for admin, warden, estate manager and supervisor. Admins keep `/api/admin/complaints`; the others use `/api/manage/complaints`, served by the same handlers with a per-request scope (`middleware/scope.js`). The client reuses the admin pages, choosing the API and links by role (`useConsole`).
3. **Scope rules:**
   - Wardens see their hostels or blocks, and nothing if none are assigned.
   - Estate managers see their departments or hostels, and everything if none are assigned.
   - Supervisors see complaints routed to them.
   - A complaint outside the caller's scope returns 404. An action the role can never take returns 403. An action in the wrong status returns 409.
4. **Status mapping:** `admin_review` is shown as "Pending Verification" and the supervisor verifies it → `resolved`. The student confirms → `verified`. A manager or the auto-close job closes → `closed`. A reopen keeps the row and the token and adds a `complaint_reopens` cycle.
5. **Routing:** category → department → the department's default supervisor. Supervisors assign only staff from their departments.
6. **Tokens:** `HHD-YYYY-NNNNNN` from the existing atomic per-year counter. Old `HMD-…` tokens stay valid.
7. **Monthly metrics are event-based,** computed from the append-only status history, so reopened complaints are never double counted. Duplicate protection:
   - one scheduled report per period (partial unique index)
   - conditional upsert
   - advisory lock on the job tick
   - unique deliveries per (report, batch, recipient)
8. **Limits are alerts only.** Restriction requires an admin, a reason and an explicitly enabled policy. Emergency complaints are always accepted.
9. **Migration 004 is additive.** Back up the database before running it (`npm run db:backup`). There are no drops or truncates.

## Phases

| # | Phase | Main changes |
|---|---|---|
| U1 | Audit and plan | This file, CHECKLIST.md, PROGRESS.md section |
| U2 | Six roles + RBAC | Roles and domains (migration 004), `management_staff` with scopes, `attachScope`, `authorize(...CONSOLE_ROLES)` on `/manage`, actor role in the audit log |
| U3 | Lifecycle and tokens | `workflow.js` (verified, closed, forward, escalate, confirm), timeline events and metadata, HHD tokens |
| U4 | Departments, Food, Laundry | `departments`, `state_classifications`, category → department routing, Food requires a state classification |
| U5 | Email | Submission email in the exact format to Admin, Warden and Estate Manager (and the supervisor), event toggles, outbox retry/back-off, `dedupe_key`, missing-recipient alerts |
| U6 | Reopen | `complaint_reopens` (append-only), reopen photos, reopen window, previous-staff notification |
| U7 | Student lifecycle | Academic/account status, deactivate/reactivate, bulk (preview → confirm), warden recommendations, graduation check |
| U8 | Complaint limits | Monitoring per period/hostel/block, reviews, CSV, admin-only restriction policy |
| U9 | Monthly reports | `reportMetrics.js`, PDF (pdfkit) and CSV, scheduler, email batches with attachments, download history, recipients |
| U10 | Dashboards | `/api/manage/dashboard` per role; client ManageDashboard; admin attention strip |
| U11–13 | Database, API, security | Migration 004 with indexes, seeds for six roles, login attempt log, masked logs, env example |
| U14 | UI | Role portals (`/warden`, `/estate`, `/supervisor`), navigation, admin pages for users, departments, limits, reports, outbox, requests and login activity, plus student confirm/reopen with photos |
| U15 | Tests | node:test + supertest against a throwaway `_test` database |
| U16 | Docs and report | DATABASE.md, API.md, README, MEMORY.md |

## Rollout

1. `cd server && npm run db:backup` (set `PG_DUMP` if the default `pg_dump` is older than the server).
2. `npm run db:migrate` applies `004_six_roles_workflow_reporting.sql`.
3. `npm run db:seed` adds departments and Food sections and maps existing categories. It never changes existing accounts. Use `db:seed:demo` only on development databases.
4. Create the real wardens, estate managers and supervisors under **Admin → Management Users**, set each department's default supervisor under **Departments**, and review **Settings** (limits, report schedule, email events).
5. Rollback: restore the backup (see [docs/DATABASE.md](docs/DATABASE.md#backups-and-rollback)).
