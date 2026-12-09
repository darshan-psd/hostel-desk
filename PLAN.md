# Upgrade plan: six roles, workflow and reporting

Plan for the "Hostel Help Desk — Complete System Upgrade" brief, based on the codebase as it stood on 2026-12-05. Status is tracked in [PROGRESS.md](PROGRESS.md), test coverage in [CHECKLIST.md](CHECKLIST.md).

## Dynamic outpass workflow (2026-12-09)

1. Migration 010 (additive; backs up legacy data in place): role `ad`, `ad_assignments`, `university_calendar` (+ Sunday weekly holiday), request workflow columns (type, priority, day type, calendar rule, workflow snapshot, policy version), stage statuses `SKIPPED_BY_POLICY` / `BYPASSED_WITH_AUTHORIZATION`, approval levels renumbered to MENTOR 1, HOD 2, AD 3, DEAN 4, WARDEN 5; generic DB guards.
2. Engine `outpass.workflow.js`: `dayTypeOf` (date override > weekly rule > working day, Asia/Kolkata), `buildWorkflow`, `assertCanDecide`, `nextStage`. Routes: working day M→H→AD→D→W; holiday M→H→AD→W (Dean skipped); emergency = one authorized approver (policy `emergency_approver_roles`) → W.
3. Server wiring (submit, decide, notify, query, PDF, reports, dashboards, admin calendar API, AD portal); client (AD portal, apply form type + route preview, dashboards, emergency lists, University Calendar page).
4. Tests + docs. Done — see PROGRESS.md and TEST_REPORT.md.

## Warden approval stage (2026-12-09)

1. Migration 009 (additive): statuses, level-4 role check, trigger order, backfill WAITING warden stage for undecided applications.
2. Server: `LEVELS` gains the warden; `FACULTY_LEVELS` keeps assignment code unchanged; warden visibility = own stage ∪ approved in hostel scope.
3. Client: statuses, `STAGES`, warden routes/nav/dashboard, admin pending-warden list.
4. Tests, docs. Done — see PROGRESS.md.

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
8. **Limits are alerts only** (the module was removed on 2026-12-08)**.** Restriction requires an admin, a reason and an explicitly enabled policy. Emergency complaints are always accepted.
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
| U8 | Complaint limits (removed on 2026-12-08) | Monitoring per period/hostel/block, reviews, CSV, admin-only restriction policy |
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

---

## Reports & Analytics module

Plan for the "Reports & Analytics Module" brief (2026-12-06). Built inside the existing app; no separate service.

**Decisions**
- New module `server/src/modules/analytics/`, mounted at `/api/reports` for the four console roles plus staff (own figures only). Scope reuses `loadScope` and is applied in SQL.
- One additive migration (`005_reports_analytics.sql`). The existing `monthly_reports` tables are not touched; `report_recipients` is reused as the approved recipient list.
- PDFs are rendered on the server with pdfkit (already a dependency), so scheduled reports need no browser. Charts in the browser use Recharts (already a dependency).
- Generation and email run in the existing advisory-locked scheduler as a database-backed queue (`FOR UPDATE SKIP LOCKED`), with retries, stale-lock recovery and a unique index against duplicate scheduled reports.
- Schedules start disabled; only authorised management users or approved recipients can receive reports.
- Settings live in `system_settings` under `reports.analytics`; no new environment variables.

**Phases:** R1 audit → R2 schema → R3 analytics service and API → R4 PDF → R5 queue and email → R6 schedules and settings → R7 client pages → R8 tests and browser checks → R9 docs. Status in [PROGRESS.md](PROGRESS.md).

**Rollout:** back up, `npm run db:migrate`, build the client, test SMTP, then add recipients and enable schedules ([REPORTS_SETUP.md](REPORTS_SETUP.md)).

---

## Student management and bulk Excel import

Plan for the "Student Management & Intelligent Bulk Excel Import" brief (2026-12-06).

**Existing architecture (Phase 1 audit)**
- A student *account* is a `users` row (role `student`) plus a `students` row. Accounts are created **only** by QR registration: the student scans a hostel or room QR code, the details are checked against the college roster (`student_registry`), and a one-time code is sent to the roster email. No admin-created passwords exist.
- `student_registry` is the roster: register number (unique, `^[A-Z0-9/-]{3,30}$`, upper case), name, department (free text), year, email, mobile. Registration copies it into the account (`students.registry_id`).
- The university uses one identifier: **register number**. "Roll number" is treated as the same field (configurable, `students.import.rollNumberIsRegisterNumber`).
- Rooms: `hostels → blocks → floors → rooms`; room numbers are unique per block only. Occupancy = open `room_assignments`.
- Department on students is free text; the `departments` table holds *maintenance* departments (complaint routing), not academic ones.
- Lifecycle (deactivate, reactivate, bulk deactivation) lives in `modules/students/students.lifecycle.service.js` and `/admin|/manage/students…` (management module).

**Decisions**
- Manual "Add student" and Excel import write to the **roster** (`student_registry`), never create accounts or passwords. Students then activate through the existing QR + email-code flow, which already prevents duplicate accounts. Imported email/phone are not marked verified.
- The roster gains optional fields (course, batch, admission date, expected graduation, alternate mobile, bed, allocated room, source, created/updated by, import batch). An allocated room reserves a bed; QR registration of that student must use the allocated room.
- A new `academic_departments` table (name, code, aliases) is the controlled list for department names; it is seeded from existing department values. Stored department text stays the canonical name, so identity verification is unchanged.
- The Students directory lists accounts **and** roster entries that have not registered yet ("Awaiting registration").
- Import pipeline (server-side, deterministic, no external services): upload → parse (SheetJS 0.20.3, formulas never evaluated, macros/password-protected files rejected) → automatic header mapping (exact → normalised → alias; fuzzy only suggests) → per-field normalisation (raw and normalised kept) → relationship resolution (hostel → block → room within the hostel) → validation and duplicate detection (in file and against roster, accounts and all users) → preview and corrections → confirm (strict = all-or-nothing transaction; valid-only = explicit) → history and audit.
- Import sessions and rows are stored in the database (`student_import_sessions`, `student_import_rows`); the uploaded file is kept in private storage only until the session finishes or expires.

**Status (2026-12-06):** S1–S10 done; 178/178 server tests pass, and the client was lint-checked, built and browser-checked. See [STUDENT_IMPORT.md](STUDENT_IMPORT.md).

**Phases:** S1 audit → S2 migration 006 → S3 mapping/normalisation/validation engine (+ unit tests) → S4 import API, template, history → S5 student CRUD, directory, exports → S6 QR integration → S7 student analytics and reports → S8 client (Students page, Add/Edit, wizard, history, analytics) → S9 tests and browser checks → S10 docs.

## DSU GatePass (student outpasses)

Built on 2026-12-08 as its own module. Plan and set-up steps: [docs/outpass/PLAN.md](docs/outpass/PLAN.md). Design: [docs/outpass/ARCHITECTURE.md](docs/outpass/ARCHITECTURE.md).
