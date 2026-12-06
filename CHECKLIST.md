# Feature and test checklist

For the "Complete System Upgrade" brief. `[x]` means built **and** verified as stated. `[~]` means built but only partly verified; the gap is noted. `[ ]` means not done.

Server tests: `cd server && npm test` (node:test + supertest against a `_test` database). Last run on 2026-12-06 (after the Reports & Analytics module): **140 tests, 140 passing**. Client: `npm run build` and `npm run lint` in `client/` both pass.

**Browser checks (2026-12-06):** headless Chrome against the built client and a `_test` database. Every page of every portal was opened at 1366 px and 390 px wide with no page errors or failed API calls, and the main flows were clicked through (details in [PROGRESS.md](PROGRESS.md)). Where an item says "page loads", its actions are covered by API tests but were not clicked in the browser.

## Roles and access (Phase 2)
- [x] Six roles in the database (`user_role` domain) and seeds: admin, warden, estate manager, supervisor, staff, student
- [x] Managers sign in with their employee ID or email; a temporary password must be changed first
- [x] 401 for anonymous users, 403 for the wrong role, 404 outside scope; supervisors assign only their departments' staff (six-roles tests)
- [x] Wardens see only their hostels/blocks; estate managers see all; supervisors see their own (six-roles tests)
- [x] Each complaint returns only the actions the caller may take; the UI shows only those
- [x] Role-based sidebar and portals `/admin`, `/warden`, `/estate`, `/supervisor`, `/staff`, `/student` (browser)

## Complaint workflow (Phase 3)
- [x] Tokens `HHD-YYYY-NNNNNN`, unique under concurrent submission (test)
- [x] Supervisor routing by category → department → default supervisor (test)
- [x] Assign staff; staff accept, start and complete; supervisor verifies; student confirms; manager closes (test)
- [x] Forward, escalate, rework, reject, cancel; invalid transitions return 409 (tests)
- [x] Auto-close after the configured days (test)
- [x] Timeline with event labels, actor role, escalation level and reopen number (API test and browser)

## Categories (Phase 4)
- [x] Food requires a TN / AP / KL section and routes to Food Services (test)
- [x] Laundry routes to Laundry Services without asking for a section (test)
- [x] Civil, Safety & Security and the other categories are mapped to departments (seed, verified on the dev database)
- [x] Admin UI for departments and food sections: edit a department and its default supervisor, add and rename a section, and the student form offers it (browser). Category → department mapping: page loads, not edited

## Email (Phase 5)
- [x] Submission email to Admin, Warden and Estate Manager (and the supervisor) in the exact subject and body format (test)
- [x] Sent once (dedupe), retried with back-off, failure recorded, manual retry (tests)
- [x] Missing recipient: the complaint is still created and admins are alerted (test)
- [x] Event toggles in settings; turning one off keeps in-app notifications (test)
- [x] No hard-coded addresses; reserved `example.com`/test domains are never emailed; SMTP user and recipients are masked in logs
- [x] Real SMTP delivery: `npm run email:test` sent through Gmail SMTP on 2026-12-06, and the log masked the recipient address

## Reopen (Phase 6)
- [x] Same complaint and token; reason required; optional photos; cycles numbered (test)
- [x] Original and later dates preserved; history rows are append-only (test)
- [x] Reopen window enforced (test)
- [x] Student confirm, reopen dialog with a photo, and the reopen history card (browser)

## Student lifecycle (Phase 7)
- [x] Deactivate keeps records and revokes sessions at once; login is refused with a clear message (test)
- [x] Reactivate; status and academic edits; append-only history
- [x] Bulk deactivation previews first, then applies in one transaction with a batch id (test)
- [x] Wardens recommend for their own hostel only; the admin decides (test)
- [x] Graduation check alerts once; never deactivates unless the policy is enabled (test)
- [x] Lifecycle card, bulk dialog and requests page (browser):
  - a warden recommends, but only for their own hostel; the admin rejects one and approves one
  - the deactivated student cannot sign in; reactivation works and the history lists every event
  - bulk preview → tick to confirm → only the selected student is deactivated, with a batch id

## Complaint limits (Phase 8)
- [x] Below, near, at and over the limit; hostel and block rules; reopen counting option (tests and service)
- [x] Alerts only; restriction needs an enabled policy, an admin and a reason; emergency complaints are still accepted (test)
- [x] Review outcomes; CSV export of all rows (test)
- [x] Monitoring page (browser):
  - limit and policy saved in Settings; review, restrict and lift as admin
  - the warden sees the list but no restrict or lift buttons
  - the restricted student sees a notice; a normal complaint is refused with no false success; an emergency is accepted

## Monthly reports (Phase 9)
- [x] Event-based metrics: new tokens counted once, reopen events counted separately (test)
- [x] Scheduled run on the configured day (Asia/Kolkata) generates the previous month exactly once, even when re-run (test)
- [x] PDF and CSV export; download history (test)
- [x] Email with PDF and CSV attachments, delivered once per batch; re-sending creates a new batch (test)
- [x] Empty period gives zeros and still exports (test)
- [x] Reports page: preview, generate, PDF and CSV download, email; add, edit and remove recipients (browser)

## Dashboards (Phase 10)
- [x] `/api/manage/dashboard` computed over the caller's scope (test)
- [x] Warden, estate manager and supervisor dashboards and the admin attention strip (browser)
- [x] Staff and student dashboards: existing, unchanged; new statuses map through shared constants

## Database (Phase 11)
- [x] Migration 004 is additive and applies on a fresh database (every test run) and on the existing development database (2026-12-05)
- [x] Backup taken before migrating the development database (`server/backups/`, git-ignored); restore steps in docs/DATABASE.md
- [x] Indexes for department, supervisor, state, last activity and resolution date

## API and security (Phases 12–13)
- [x] Validation (Zod), consistent envelope, pagination, parameterized SQL, transactions, audit log with actor role
- [x] Login attempt log (success and failure reasons, never passwords) with an admin viewer
- [x] Concurrency: row locks on complaint actions, `SKIP LOCKED` for jobs and outboxes, advisory lock for the scheduler
- [x] `.env.example` holds placeholders only (real-looking SMTP credentials removed)

## Reports & Analytics module
- [x] KPIs, previous-period change (null when previous is 0), filters and empty periods (`reports-analytics.test.js`)
- [x] Complaint report paging, sort, search and CSV export
- [x] Hostel drill-down (hostel → block → floor → room) and attention thresholds
- [x] Maintenance, staff and feedback reports; feedback hides student identity
- [x] RBAC: student and anonymous blocked; staff see only their own row; warden scope; admin-only schedules, settings, sending and logs; other users' reports return 404
- [x] PDF generation for every report type, including an empty period; file naming
- [x] Recipient validation (unauthorised addresses rejected) and de-duplication
- [x] Email subject/body format; failure, retry and backoff; crashed-job recovery
- [x] Duplicate prevention and missed-run catch-up for scheduled reports; calendar and leap-year rules
- [x] Report audit log is append-only; retention purge removes expired files
- [x] Default schedules exist and are disabled
- [x] Browser: all 8 pages as admin, warden and staff ("My Performance") at 1366 px and 390 px, no error states (2026-12-06). PDF generation and download are covered by API tests
- [ ] Real SMTP delivery of a scheduled report (needs recipients configured and a schedule enabled by an admin)
- [ ] Load test with production-sized data

## Student management & bulk import (`student-import.test.js`, 2026-12-06)
- [x] Mapping: canonical, label and alias matches; fuzzy matches only suggested; sample-value checks; duplicate headers and field conflicts; roll number setting; "E-mail" spellings
- [x] Normalisation: names, register numbers (precision loss), email, Indian/international phones, academic years, ambiguous dates, graduation year only, placeholders, formulas
- [x] File intake: type sniffing, macro, password and zip-bomb refusal, size and row limits, RBAC (admin only)
- [x] Template with reference sheets from the live database
- [x] Preview writes nothing; strict all-or-nothing import; idempotent confirm; re-import creates no duplicates
- [x] Duplicates in file, identity conflicts and valid-only mode; hostel → block → room resolution and capacity in file order
- [x] Corrections keep the original value; exclusion; update mode with approval of sensitive changes; strict_new
- [x] Concurrent change rolls back a strict import; retry; restart recovery; cancel and expiry; compensating rollback (deactivate, never delete)
- [x] CSV keeps leading zeros; sheet choice; 5,000 rows imported in about 1 s
- [x] Manual add/edit with the same rules; directory, summary and warden scope; exports in CSV, XLSX and PDF
- [x] QR registration of an imported student only into the reserved room; reserved beds count against capacity
- [x] Student analytics (`/api/reports/students`): real counts, warden scope, no personal data; Student Summary PDF; readable labels
- [x] Browser (2026-12-06, 1440 px): Students page (admin, warden), roster page, wizard mapping, preview and result steps, import history, Student Analytics
- [ ] Browser: the Add Student modal and the upload step submitted from the UI (both covered by API tests only)
- [ ] Load test above 5,000 rows against production-like data

## Pagination (2026-12-06)
- [x] Every table shows 20 rows per page. Server-paginated lists default to 20; tables that load all rows page client-side (browser: Students, import rows, audit log, rooms, users, import history; the Student Analytics table view goes to page 2 of 30 rows)

## Authentication regression (existing suite)
- [x] Valid and invalid login, lockout, deactivated accounts, unauthorized routes, tampered tokens, refresh rotation and replay, logout invalidation, password reset

## Browser checks
- [x] Sign in as each demo role and walk a Food complaint from submission to close, then reopen it (2026-12-06)
- [x] Admin: create a warden with a hostel scope; generate, download and email a monthly report (2026-12-06)
- [x] Admin: edit departments and food sections; retry one and retry all failed emails; bulk deactivation; decide a warden's recommendation (2026-12-06)
- [x] Student: confirm a resolved complaint; reopen with a photo (2026-12-06)
- [x] Phone-width layout (390 px) of every page: no sideways scrolling (2026-12-06)
- [x] Real SMTP delivery (`npm run email:test -- you@address`, 2026-12-06)
