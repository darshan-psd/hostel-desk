# Feature and test checklist

For the "Complete System Upgrade" brief. `[x]` means built **and** verified as stated. `[~]` means built but only partly verified; the gap is noted. `[ ]` means not done.

Server tests: `cd server && npm test` (node:test + supertest against a `_test` database). Last run on 2026-12-06 (after the second browser pass): **114 tests, 114 passing**. Client: `npm run build` and `npm run lint` in `client/` both pass.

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

## Authentication regression (existing suite)
- [x] Valid and invalid login, lockout, deactivated accounts, unauthorized routes, tampered tokens, refresh rotation and replay, logout invalidation, password reset

## Browser checks
- [x] Sign in as each demo role and walk a Food complaint from submission to close, then reopen it (2026-12-06)
- [x] Admin: create a warden with a hostel scope; generate, download and email a monthly report (2026-12-06)
- [x] Admin: edit departments and food sections; retry one and retry all failed emails; bulk deactivation; decide a warden's recommendation (2026-12-06)
- [x] Student: confirm a resolved complaint; reopen with a photo (2026-12-06)
- [x] Phone-width layout (390 px) of every page: no sideways scrolling (2026-12-06)
- [x] Real SMTP delivery (`npm run email:test -- you@address`, 2026-12-06)
