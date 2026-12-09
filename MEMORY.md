# Project memory

Working context for anyone continuing this project, human or AI. It holds the conventions, invariants and pitfalls that you can't see from one file. For *what* is built, see [PROGRESS.md](PROGRESS.md); for setup, see [README.md](README.md); for the schema, see [docs/DATABASE.md](docs/DATABASE.md).

_Last updated: 2026-12-08 (DSU GatePass)_

## What this is
**DSU Help Desk** (Hostel Help & Maintenance Desk) is for Dhanalakshmi Srinivasan University hostels. Students report problems; wardens, the estate manager and supervisors manage them; maintenance staff fix them; admins (hostel coordinators) oversee everything. There are six portals in one React app: `/student`, `/staff`, `/admin`, `/warden`, `/estate` and `/supervisor`. The last four share one complaint console (see below).

- **Client:** React 19, Vite 8, Tailwind 4, React Router 7, Axios, Recharts and lucide-react. The `@/` alias maps to `client/src`.
- **Server:** Node 20.19+, Express 5 (ESM), Zod 4, `pg` with plain SQL (no ORM), multer, nodemailer and JWT.
- **Database:** PostgreSQL 13+.
- **Ports:** API on **4000** (not 5000, which AirPlay uses on macOS); web on **5173**. Vite proxies `/api`, so the refresh cookie stays first-party.

## Where things live
- **Server modules** are in `server/src/modules/<domain>/`, layered `*.routes → *.controller → *.service → *.repository`, with `*.validation.js` holding the Zod schemas.
- **Role routers** are `server/src/routes/{admin,manage,student,staff}.routes.js`. The role check is applied **once** in `routes/index.js` (`authenticate, authorize(ROLE)`); `/manage` allows all four console roles, and a few `/manage` routes narrow further (e.g. students: admin + warden).
- **Scope:** `middleware/scope.js` → `req.scope` (`loadScope(user)`). Every console query takes the scope: admin = all; warden = their hostels/blocks (none assigned → sees nothing); estate manager = their departments/hostels (none → everything); supervisor = `complaints.supervisor_id = me`. Out of scope → **404**, never 403.
- **One console, two prefixes:** `/api/admin/complaints` and `/api/manage/complaints` mount the same router. Client pages in `features/admin/pages/Admin*` are reused by every console role through `useConsole()` (`{ role, api, base, isAdmin }`), so links must use `base`, not a hard-coded `/admin`.
- **Complaint status rules:** `modules/complaints/workflow.js`. It is the single source of truth.
- **Complaint actions** (review, forward, assign, accept, start, complete, approve/verify, rework, confirm, close, escalate, reject, cancel, reopen): `modules/complaints/complaintActions.service.js`. A role that can never do an action gets 403 `ACTION_NOT_ALLOWED`; a permitted role in the wrong status gets 409 `INVALID_TRANSITION`.
- **Routing:** category → `departments` → `default_supervisor_id`. Supervisors can only assign staff whose `department_id` they cover.
- **Staff and student data scoping:** `complaintDetail.js` and `complaints.query.js`.
- **Identity verification:** `modules/registration/identityVerification.js`. It is designed to be swapped out (SSO or SMS later).
- **Background jobs:** `jobs/scheduler.js` runs overdue, auto-close, graduation check, monthly report and report delivery every `JOBS_INTERVAL_MINUTES` under `pg_try_advisory_lock(74201001)` (safe with several instances; `JOBS_ENABLED=false` + `npm run jobs:run` from cron also works). `jobs/emailDeliveryWorker.js` drains the notification outbox every `EMAIL_POLL_SECONDS`.
- **Monthly reports:** `modules/monthly-reports/` — `reportMetrics.js` (event-based, from status history), `reportExport.js` (pdfkit + CSV), `monthlyReports.service.js` (schedule, upsert, batches, deliveries).
- **Reports & Analytics:** `modules/analytics/` at `/api/reports` — `analytics.filters.js` (presets, periods, `complaintWhere` scope + filters), `analytics.service.js` (KPIs and reports), `analytics.pdf.js`, `analytics.jobs.js` (queue, schedules, email), `analytics.reports.service.js` (history, schedules, settings). Client in `client/src/features/reports/`. Formulas: [REPORTS_API.md](REPORTS_API.md).
- **Student management & import:**
  - `modules/student-import/` (fields, mapping, normalize, parse, validate, service, template, routes at `/api/admin/student-imports`).
  - `modules/students/students.directory.service.js`: the directory UNION of accounts and roster entries, plus manual add/edit and form options.
  - `students.reports.service.js`: exports. `analytics/analytics.students.js`: `/api/reports/students`.
  - Client: `features/admin/pages/Student*Page.jsx`, `RosterStudentPage.jsx`, `features/admin/students/`, `features/reports/pages/StudentAnalyticsPage.jsx`. Docs: [STUDENT_IMPORT.md](STUDENT_IMPORT.md).
- **DSU GatePass (student outpasses):** `modules/outpass/`, client `features/outpass/`. Adds the roles `mentor`, `hod` and `dean` with the portals `/mentor`, `/hod` and `/dean`. Read [docs/outpass/MEMORY.md](docs/outpass/MEMORY.md) before changing it.
- **Email:** `integrations/email/` with `console`, `smtp` and `test` transports. Which events email is a setting (`notifications.email_events`, Admin → Settings). The submission email body/subject is `renderSubmissionEmail` in `templates.js` and must keep the brief's exact format. Recipients come from user accounts: admins + wardens of the hostel/block + estate managers + the routed supervisor; if a warden or estate manager is missing, admins get a `system.missing_recipient` notification.
- **Pagination: 20 rows per page everywhere.** Server list endpoints default to 20 (`pagination(query, 20)`, max 100). Client pages use `DEFAULT_PAGE_SIZE` from `constants/pagination.js`. `DataTable`, `SimpleTable` and other tables page client-side (`hooks/usePagedRows.js`) when given more than 20 rows, so server-paginated lists must request 20 or they would be paged twice. Exceptions: the student and staff complaint card lists (10), notifications (15) and the QR code grid (48) are not tables.
- **Client:** pages in `client/src/features/<area>/pages/`, routes in `client/src/routes/router.jsx` (lazy-loaded per page), API wrappers in `client/src/api/*.api.js`, shared UI in `components/ui/`.

## Invariants: don't break these
- **Schema changes only through a new numbered migration** in `server/src/db/migrations/`. Never edit an applied one; the migrator checks checksums. The latest is `008_outpass_gatepass.sql`. **Back up first** (`npm run db:backup`).
- **One transaction per action.** Status change, status history, notifications, the email delivery row and the audit log are written together, with the complaint row locked. Pass the transaction's `db` down; don't use the pool inside an action.
- **Completed always goes to Pending Verification (`admin_review`).** Staff can never resolve. The supervisor (or estate manager/admin) verifies → `resolved`; the student confirms → `verified`; a manager or the auto-close job → `closed`.
- **Reopen keeps the same row and token.** Each reopen adds a `complaint_reopens` row (number, reason, previous status/dates/staff); photos link to it. `complaint_status_history`, `complaint_reopens` and `student_account_history` are append-only (triggers).
- **Tokens:** `HHD-YYYY-NNNNNN` from `ticket_counters`. Old `HMD-YYYY-NNNNN` rows stay valid (the CHECK accepts both).
- **No duplicates:** notifications carry `dedupe_key` (unique per user); one scheduled monthly report per period (partial unique index + conditional upsert); report deliveries unique per (report, batch, recipient).
- **Deactivating a student keeps every record**, revokes their sessions and frees their bed (the room assignment is ended, not deleted) in the same transaction. Reactivation does not restore the room; an admin assigns one. Suspending keeps the bed.
- **Accounts are created only by QR registration.** Manual add and Excel import write `student_registry` roster entries, never users or passwords, and never mark email or phone verified. Student records are deactivated, never deleted; an import rollback deactivates unregistered entries only.
- **Reserved beds count as occupied.** An active, unregistered roster entry with `allocated_room_id` holds a bed (`ROSTER_UNREGISTERED` in `import.validate.js`). Every capacity check counts reservations except the entry's own (`lockRoomForAssignment(..., { exceptRegistryId })`). QR registration of that student must use that room (`ROOM_NOT_ALLOCATED`).
- **The import never guesses.** Fuzzy header matches stay `suggested` until accepted, ambiguous dates are errors, and hostels, rooms and departments are never auto-created. Mapping is local and deterministic, with no external services.
- **The room comes from the server-side verification record**, never from the browser, during registration.
- **Complaints keep snapshots** (`category_name`, `problem_title`), so catalogue edits never rewrite history.
- **Outpass approval is Mentor → HOD → Dean.** The warden is only informed, and an administrator can reassign or revoke but never approve. Database triggers enforce the order.
- **The audit log is append-only.** A database trigger blocks UPDATE and DELETE.
- **Soft delete** (`deleted_at`) applies to master data, and unique indexes ignore soft-deleted rows.
- **Role pinning in the database:** the `admins`, `students` and `maintenance_staff` tables reference `users(id, role)`.
- **Response envelope:** `{ success, data, message?, meta? }` or `{ success:false, error:{ code, message, details? } }`. Validation errors return **422** with `details.fields`.
- **Every authenticated request checks that the session is still live in the database**, so logout and deactivation take effect immediately. Users with a temporary password are blocked from all role APIs by the server, not only by the UI.
- **Photos:** the real type is checked from magic bytes, files are stored privately in `server/storage/uploads`, and they are served only through HMAC-signed links that expire.

## Status groupings (often confused)
| View | Pending | In progress | Done |
|---|---|---|---|
| Student summary | submitted, reviewed, assigned, accepted, reopened | in_progress, completed, admin_review | resolved (closed: rejected, cancelled) |
| Admin dashboard | submitted, reviewed, reopened | Assigned = assigned, accepted · Completed = completed, admin_review | resolved |
| After the upgrade (server `SQL.OPEN` / `DONE`) | open = everything except DONE and rejected/cancelled | — | DONE = resolved, verified, closed; TERMINAL = DONE + rejected, cancelled |

Labels: `reviewed` = "Under Review", `admin_review` = "Pending Verification", `verified` = "Verified by student".

## Remark visibility
`all` is seen by the student, staff and admins. `staff_admin` is hidden from the student. `admin_only` is an internal note. Staff remarks are visible to the student.

## Pitfalls
- **Tests wipe a database.** `TEST_DATABASE_URL` must end in `_test`, and the test helper refuses to run otherwise. The tests also wipe `server/storage/test-uploads`. They run serially (`--test-concurrency=1`).
- **`npm run db:reset` deletes all data and uploaded files.** It is disabled in production.
- **`@example.com` addresses are never emailed**, even with SMTP. This is intentional: demo accounts use them. Use a real address with `npm run email:test -- you@address`.
- **`DEV_SHOW_OTP=true`** shows registration codes on screen. The API refuses to start in production with it on.
- **Gmail SMTP** needs an App Password. Whitespace in `SMTP_PASS` is stripped automatically.
- **Sign-in accepts any identifier:** email, register number, staff ID, admin ID or management employee ID. The server decides the role. Every attempt is written to `login_attempts`.
- **Never print `server/.env`.** It holds real SMTP and database secrets. `.env.example` must hold placeholders only (real-looking credentials were removed on 2026-12-05).
- **Report dates use `APP_TIMEZONE`** (Asia/Kolkata). Use `dayStartSql`, `dayEndSql` and `localSql` from `server/src/utils/time.js`; a bare `::date` or `date_trunc()` on a timestamp uses the database session's timezone.
- **Staff belong to a department through `maintenance_staff.department_id`.** Supervisor staff lists, team workload, department counts and analytics use it; the `department` text is only a fallback label.
- **A deactivated supervisor counts as no supervisor** (`noSupervisor` filter, dashboard count and notifications), although `complaints.supervisor_id` keeps pointing to them.
- **No department scope means all departments.** Never leave an account without its last department as a side effect; deleting a department is refused in that case.
- **A dashboard or report figure must open a list with the same filters.** Report links go through `complaintListLink` in `client/src/features/reports/reportUtils.js`.
- **The complaint-limit module and student restrictions were removed on 2026-12-08.** The `complaint_limit_reviews` table, the `students.complaint_restricted*` columns and the `complaint_limits` setting are still in the database but unused.
- **Postgres rejects unused bind parameters** ("bind message supplies N parameters"). In the analytics SQL, build params per query or inline already-validated integers.
- **Analytics populations differ:** the cohort is complaints *created* in the period (current status); staff figures use assignments made in the period; feedback uses feedback submitted in the period. Don't mix them in one ratio.
- **Report schedules are disabled by default** and must never be enabled by tests or seeds. Report recipients must be active management users or active `report_recipients`. Delivery status `accepted` ≠ delivered.
- **pdfkit standard fonts are WinAnsi only.** Characters like ▲ ★ ≥ print as garbage in report PDFs; use plain text.
- **Zod 4:** `z.record(z.enum([...]), …)` requires *every* key. Use `z.partialRecord` for optional keyed objects. `.extend({ x: z.undefined() })` becomes "nonoptional"; use `.omit()`.
- **The student directory defaults to `registration=registered`** for backward compatibility. The Students page sends `all` to include roster entries awaiting registration.
- **SheetJS is installed from the SheetJS CDN tarball** (`xlsx-0.20.3.tgz`); the npm registry's 0.18.5 is outdated and vulnerable. Don't pass `codepage` (the codepage tables aren't loaded). CSV is decoded to a UTF-8 string first.
- **`pg_dump` version:** the default `pg_dump` (16) fails against the PG 18 server. Use `PG_DUMP=/Library/PostgreSQL/18/bin/pg_dump npm run db:backup`.
- **Seed admins must change their password at first sign-in** (`SEED_ADMIN_FORCE_PASSWORD_CHANGE`). Tests do this step explicitly.

## Demo accounts (after `npm run db:setup`)
- **Admin:** `admin1@example.com` (also `admin2`, `admin3`), password `Admin@12345`. A password change is forced at first sign-in.
- **Student:** `22CSE1001`, password `Demo@12345`.
- **Staff:** `STF-E01`, `STF-P01`, `STF-N01`, `STF-F01`, `STF-C01`, `STF-K01` (Food), `STF-L01` (Laundry), `STF-S01` (Security), password `Demo@12345`.
- **Wardens:** `WRD-ABH`, `WRD-NGH` · **Estate manager:** `EST-01` · **Supervisors:** `SUP-MNT` (Electrical/Plumbing/Civil/Housekeeping/IT), `SUP-FOOD`, `SUP-SVC` (Laundry/Security/General), password `Demo@12345`.
- **Outpass approvers:** `MEN-CSE`, `MEN-IT`, `HOD-CSE`, `HOD-IT`, `DEAN-SET`, password `Demo@12345`.
- **Second student:** `21ITE1007` (ABH, graduation due, used for lifecycle demos).
- **Unregistered roster students for testing registration:** `23MEC1003`, `23CSE1004`, `22ECE1002`, `24EEE1005`.

## Common commands (from the repo root)
`npm run install:all` · `npm run db:setup` · `npm run dev` · `npm run dev:lan` (phone testing) · `npm test` · `npm run lint` · `npm run build` · `npm run qr:links` · `npm run email:test -- addr` · in `server/`: `npm run db:backup` · `npm run jobs:run`

## How to keep these docs current
- After adding a feature, update PROGRESS.md: add it under the right phase or under "Additions after the brief", and tick off "Open items".
- When a new convention, invariant or pitfall turns up, add it here.
- When the schema changes, also update `docs/DATABASE.md`; when endpoints change, `docs/API.md`; tick [CHECKLIST.md](CHECKLIST.md) only for what is tested.

## Decision 2026-12-09: warden approves
The Hostel Warden is now the final (4th) outpass approver (migration 009). This reverses the earlier "warden is informed only" decision. See docs/outpass/MEMORY.md.
