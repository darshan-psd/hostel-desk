# Implementation progress

Tracks every requirement from the project brief. ✅ done · ⚠️ done with a noted limitation

## Warden approval stage and Warden Portal (2026-12-09)

Brief: "Warden Portal Implementation, Approval Workflow & Full System Quality Audit". Workflow is now Student → Mentor → HOD → Dean → **Hostel Warden** → outpass generation.

| Item | Status |
|---|---|
| Migration `009_outpass_warden_approval.sql` (+ manual `.down.sql`): `PENDING_WARDEN`, `REJECTED_BY_WARDEN`, level-4 `WARDEN` approvals, DB trigger enforces the 4-stage order; undecided applications get a WAITING warden stage | VERIFIED (tests, applied to dev DB after backup `backups/hostel_desk-2026-12-09T05-34-52-757Z.dump`) |
| Server state machine: warden decide/reject via `PATCH /api/warden/outpasses/:id/approve|reject`, row lock + transaction, duplicate/concurrent decisions → 409, other-hostel warden → 404, admin can reassign the warden stage | VERIFIED (`server/tests/outpass.test.js`) |
| Notifications: submission → Mentor, each approval → next approver + student progress, Dean → Warden, Warden → student, rejection at any stage → student; deduplicated; email via existing outbox | VERIFIED (tests) |
| PDF: 4 approvals listed; legacy 3-approval outpasses still generate | VERIFIED (tests) |
| Warden Portal: Warden Dashboard (hostel students, pending/approved/rejected/currently valid outpasses, upcoming exits, pending/resolved complaints, recent queue, hostel-wise + monthly charts), Student Management, Outpass Requests, Approved, Rejected, Hostel Complaints, Notifications, Reports, Profile | IMPLEMENTED, TESTED (unit/build); not clicked through in a browser |
| Admin: "Pending Warden Approval" list and card, warden approval column | IMPLEMENTED, TESTED (build) |

Status naming: the brief's single `REJECTED` is kept as four stage-specific statuses (`REJECTED_BY_MENTOR` … `REJECTED_BY_WARDEN`), which existing data, reports and filters already use.

## DSU GatePass: student outpasses (2026-12-08)

Brief: "MASTER PROMPT — DSU GATEPASS WITH DEAN APPROVAL PORTAL". Workflow: Student → Mentor → HOD → Dean → warden informed → student generates the outpass.

- ✅ Migration `008_outpass_gatepass.sql`, the `outpass` module, portals for mentor, HOD and dean, outpass pages for student, warden and admin, six new import columns, reports and schedules.
- ✅ Server 241 of 241 and client 54 of 54 tests pass; lint and the production build are clean; main flows clicked through in Chrome.
- ⚠️ **Pending Verification:** real email delivery, printing on paper, some admin dialogs in the browser, and a run with the university's real accounts. Full list in [docs/outpass/CHECKLIST.md](docs/outpass/CHECKLIST.md#pending-verification).
- ⚠️ Students can apply only after an administrator has created and assigned mentors, HODs and deans.

Details: [docs/outpass/PROGRESS.md](docs/outpass/PROGRESS.md).

## Module connections, and complaint limits removed (2026-12-08)

- Checked how the modules and the six role portals connect, and fixed what was broken. Details in [AUDIT_REPORT.md](AUDIT_REPORT.md#follow-up-how-modules-and-roles-connect-2026-12-08).
- Removed the complaint-limit module and student complaint restrictions. This supersedes the notes about them further down.
- New migration: `007_staff_departments.sql`.

## Reports & Analytics module (2026-12-06)

Brief: "MASTER PROMPT — Reports & Analytics Module". API and formulas in [REPORTS_API.md](REPORTS_API.md); operations in [REPORTS_SETUP.md](REPORTS_SETUP.md); tests in [TEST_REPORT.md](TEST_REPORT.md).

| Phase | Scope | Status |
|---|---|---|
| R1 | Audit of the existing reporting, scope and job code; plan ([PLAN.md](PLAN.md#reports--analytics-module)) | ✅ |
| R2 | Migration `005_reports_analytics.sql`: schedules, generated reports, delivery logs, append-only report audit; 3 disabled default schedules | ✅ |
| R3 | Analytics service (`modules/analytics/`): global filters, role scope in SQL, 15 KPIs with previous-period change, dashboard, complaint, hostel (drill-down), maintenance, staff and feedback reports, CSV export | ✅ |
| R4 | Server-side PDF (pdfkit): cover, executive summary, vector charts, sections, details, observations, page numbers | ✅ |
| R5 | Background queue: generation, per-recipient email delivery, retries with backoff, stale-lock recovery, duplicate prevention, missed-run catch-up, retention purge | ✅ |
| R6 | Schedules (weekly/monthly/yearly, Asia/Kolkata), Email Report Settings, preview, test email, send now | ✅ |
| R7 | Client: "Reports & Analytics" sidebar section with 8 pages (staff get "My Performance"), Recharts charts with table views | ✅ |
| R8 | Tests (26 new, 140 total passing), lint, build, browser checks for admin, warden and staff at 1366 px and 390 px | ✅ |
| R9 | Documentation | ✅ |

**Notes and limitations**
- ⚠️ Migration 005 was first applied to the development database **before** a backup completed (the default `pg_dump` 16 refused the PostgreSQL 18 server and the error was hidden). The database had no complaints and the migration is additive only. A backup was taken right after with `pg_dump` 18: `backups/hostel_desk-2026-12-06T11-46-52-905Z.dump`.
- ⚠️ Each recipient receives an individual email. CC/BCC types are recorded in the delivery log but are not shown as message headers.
- ⚠️ "Accepted" means the SMTP server accepted the message, not that it reached the inbox.
- ⚠️ Status KPIs show the **current** status of complaints raised in the period, not the status at the period end.
- The dashboard cache is in memory (60 s) per server instance.
- The older *Monthly Reports* module (Admin) is kept unchanged alongside the new module.
- Schedules are disabled until an admin adds recipients and enables them. No real report email was sent during development or testing.

## Upgrade: six roles, workflow, reporting (started 2026-12-05)

Brief: "MASTER DEVELOPMENT PROMPT — Hostel Help Desk — Complete System Upgrade". Plan in [PLAN.md](PLAN.md); checklist in [CHECKLIST.md](CHECKLIST.md).

| Upgrade phase | Scope | Status |
|---|---|---|
| U1 | Audit + plan ([PLAN.md](PLAN.md), [CHECKLIST.md](CHECKLIST.md)) | ✅ |
| U2 | Six roles + RBAC (scope middleware, 401/403/404, audit actor role), portals `/warden` `/estate` `/supervisor`, role navigation | ✅ |
| U3 | Lifecycle incl. Pending Verification → Resolved → Verified → Closed, Reopened; forward, escalate; HHD-YYYY-NNNNNN tokens; timeline events | ✅ |
| U4 | Departments, Food (TN/AP/KL), Laundry, Civil, Safety categories + routing; admin Departments page; category → department mapping | ✅ |
| U5 | Submission email (agreed format) to Admin/Warden/Estate Manager (+ supervisor), event toggles, outbox retry, dedupe, missing-recipient alert; Email Outbox page | ✅ |
| U6 | Reopen with same token, cycles, photos, window; student reopen dialog + reopen history card | ✅ |
| U7 | Student lifecycle (deactivate/reactivate/bulk/recommend/graduation check); lifecycle card, bulk dialog, Deactivation Requests page | ✅ |
| U8 | Complaint limit monitoring (alerts, review, CSV, admin-only restriction); Complaint Limits page (admin + warden) | Removed on 2026-12-08 |
| U9 | Monthly reports (event-based metrics, PDF/CSV, schedule, email batches, history); Monthly Reports page | ✅ |
| U10 | Role dashboards (`/api/manage/dashboard`, ManageDashboard, admin attention strip) | ✅ |
| U11–13 | Migration 004 (applied to the dev DB after a backup), seeds for 6 roles, `/api/manage`, login-attempt log + page, masked logs, placeholder-only `.env.example` | ✅ |
| U14 | Settings (closing/reopen, limits incl. hostel/block rules, report schedule, email events, lifecycle, specializations); Management Users page; student Food section picker and confirm button | ✅ browser-checked 2026-12-06 (see below) |
| U15 | Tests: **114 passing** (85 existing, updated for the new behaviour, + 29 in `six-roles.test.js`); client build + lint clean | ✅ |
| U16 | Docs: [docs/API.md](docs/API.md), [docs/DATABASE.md](docs/DATABASE.md), README, MEMORY.md, `.env.example` | ✅ |

**Browser walkthrough (2026-12-06).** Headless Chrome against the built client and a `_test` database (console email transport, so no real mail was sent):
- Signed in as admin, warden, estate manager, supervisor, staff and student, and opened every page of each portal at desktop width (1366 px) and phone width (390 px). There were no page errors, no failed API calls and no sideways scrolling. The only console messages were the expected 401s from the session check on the sign-in page.
- One Food complaint went through the whole lifecycle in the UI:
  - submit with a TN/AP/KL section (token `HHD-2026-000001`)
  - the warden sees it; the Food supervisor assigns the cook (only Food staff are offered)
  - the cook accepts, starts and completes the work
  - the supervisor verifies → Resolved; the student confirms → Verified; the admin closes → Closed
  - the student reopens with a photo: same token, "Reopened ×1", reopen history with the photo
- Email outbox: the submission email went to the 3 admins, the hostel's warden, the estate manager and the supervisor. The reopen email also reached the previous staff member.
- Admin: created a warden with a hostel scope (a temporary password is shown; the first sign-in goes to change-password). Generated a report for the current month: the figures match the run above, PDF and CSV downloaded, and the email was queued for 3 recipients.
- Fixed along the way:
  - the Monthly Reports form overflowed at desktop width
  - "All hostel" / "All category" filter labels (now plural)
  - staff screens still said "the hostel office will review" (the supervisor verifies now)
  - a reopened complaint's progress bar showed every step as done
  - a report test that failed every evening after 18:30 UTC because it used the UTC date instead of the Asia/Kolkata one

**Second browser pass (2026-12-06).** 32 scripted checks, all passing. They cover:
- departments and food sections (a new section appears on the student form)
- report recipients: add, edit and remove
- complaint-limit settings, review, restrict and lift, including what the warden and the student see
- warden recommendations: a warden cannot recommend outside their hostel; the admin approves or rejects; a deactivated student cannot sign in; reactivation; the lifecycle history
- bulk deactivation: preview, a confirm button that stays disabled until the box is ticked, and only the selected student deactivated
- email outbox: retry one, and retry all

Fixed: a restricted student was not told until a submission failed. `GET /api/student/complaint-options` now returns `restriction`, and the Raise Complaint page and the student dashboard show a notice (test added).

**Still open for the upgrade:**
- Real SMTP delivery was re-tested on 2026-12-06: `npm run email:test` was accepted by Gmail SMTP. Run it again after rotating the app password.
- Real wardens, estate managers and supervisors must be created and each department given a default supervisor before go-live. Until then, submission emails reach admins only, and admins get a missing-recipient alert.
- Rotate the Gmail app password that was in `server/.env.example`.

---

## Original build

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Project foundation | ✅ |
| 2 | Student portal: QR registration, verification, profile, dashboard, complaint form, uploads | ✅ |
| 3 | Complaint management: tickets, lists, tracking, history, timeline, notifications | ✅ |
| 4 | Admin portal: dashboard, complaint management, search/filters, priority, assignment, remarks | ✅ |
| 5 | Maintenance staff: staff accounts, portal, accept/start/complete, completion photos | ✅ |
| 6 | Hostel, block, floor, room, room-assignment and QR management | ✅ |
| 7 | Notifications (all roles), feedback, reopening | ✅ |
| 8 | Reports, analytics, audit logs, integration | ✅ |
| + | After the brief: hostel-level QR codes, real email (SMTP) and assignment emails | ✅ (see [Additions after the brief](#additions-after-the-brief)) |

**Verification.**
- 83 API integration tests in 6 files (`npm test`) cover:
  - auth (17)
  - registration (21)
  - the full complaint lifecycle and role boundaries (13)
  - student complaints and uploads (13)
  - admin management, QR codes, settings, reports and audit logs (15)
  - assignment emails and the delivery worker (4)
- Browser checks drove the whole lifecycle across all three portals, plus every admin page, with no console errors.

> **Status on 2026-12-04:** all features are built. What remains is production hardening and some doc fixes. See [Open items](#open-items-as-of-2026-12-04).

---

## Phase 1 — Foundation ✅
- React + Vite + Tailwind client; Express 5 API; PostgreSQL with migrations and seeds.
- **Sign-in and sessions:**
  - JWT access tokens (in memory) with rotating httpOnly refresh cookies.
  - bcrypt password hashing.
  - Account lockout after failed attempts, plus rate limiting.
- **Passwords:** forgot/reset and change password; forced change for temporary passwords.
- **Backend RBAC:** `authenticate` + `authorize(role)` on each role's router; services also scope every query to the caller.
- **Shared UI kit:** layouts, DataTable, Modal, ConfirmDialog, toasts, Pagination, SearchBar, badges, StatCard, plus empty, error and loading states.

## Phase 2 — Student portal ✅
- **QR registration (hostel code)** (`/register/h/:token`, added 2026-12-01):
  - One QR code per hostel. The student picks block (if more than one), floor number and room; full rooms can't be picked.
  - The server checks that the room belongs to that hostel and is in service, then stores it in the verification record.
- **QR registration (room code)** (`/register/r/:token`): still works. Hostel, block and room come from the code and are locked.
  - Either way, the room is taken from the server-side verification record, never from the browser.
- **Identity verification** (`registration/identityVerification.js`, swappable):
  - The details must match the college roster, then an OTP is sent to the college email.
  - Codes are stored as keyed hashes.
  - Attempts are claimed atomically.
  - Resends have a cooldown and a cap; there is also a per-hour limit per register number.
- **Account creation:** links the room (capacity checked under a row lock), signs the student in and opens the dashboard; afterwards they sign in normally.
- **Room linking:** a signed-in student without a room can link one by scanning the hostel code and choosing the room (or by scanning a room code).
- **Student profile:** view details; edit mobile; change password.
- **Student dashboard:** Total / Pending / In Progress / Resolved cards, recent complaints, status overview and quick actions.
- **Raise Complaint:**
  - category → problem; "Other Problem" requires typed text
  - description, priority and photos
  - room and student come from the account
- **Photos:** client and server validation, real-type (magic-byte) check, private storage, signed expiring URLs, previews and a viewer.

## Phase 3 — Complaint management ✅
| Requirement | Where |
|---|---|
| Unique ticket IDs `HMD-YYYY-NNNNN` (per-year atomic counter) | `complaints.repository#nextTicketNumber` |
| Status lifecycle with role rules; "Completed" always followed by "Admin Review" (never auto-resolved) | `complaints/workflow.js` |
| Status history for every change (actor, role, note) | `complaint_status_history`, `ComplaintTimeline` |
| My Complaints (search, status, category, priority, pagination) | `/student/complaints` |
| Track Complaint (by ticket ID, plus open complaints) | `/student/track` |
| Complaint History (resolved / rejected / cancelled) | `/student/history` |
| Tracking page: ticket, category, problem, description, priority, location, date, assigned staff, status, progress stepper, timeline, admin & staff remarks, photos | `/student/complaints/:id` |
| In-app notifications: bell with unread count (polled), dropdown, full page, mark read / all read | `NotificationBell`, `/…/notifications`, `/api/notifications` |

## Phase 4 — Admin portal ✅
| Requirement | Where |
|---|---|
| Dashboard cards: Total, Submitted/Pending, Assigned, In Progress, Completed, Resolved, High Priority, Emergency; each clickable to a pre-filtered list | `AdminDashboard`, `/api/admin/dashboard` |
| Charts: by category, status, hostel, block, monthly trends, staff workload, priority | Recharts (`BarList`, `TrendChart`, `WorkloadChart`); bars click through to filtered lists |
| Search: ticket, student name, register number, hostel, block, room | `/admin/complaints` |
| Filters: category, problem, status, priority, staff, hostel, block, room, date range (+ overdue, unassigned, sort), CSV export | `/admin/complaints`, `complaints.query.js` |
| Emergency complaints highlighted | red rows, “Needs attention” panel |
| Detail: student, hostel/block/room info, images, timeline, remarks, assignment history, feedback | `/admin/complaints/:id` |
| Actions: review, change priority, assign / reassign, remarks (visibility + important), approve & resolve, request rework, reject (reason), reopen, cancel | `complaintActions.service.js` |
| Category & problem management: create, edit, delete when unused, activate/deactivate, reorder; inactive items hidden from new complaints; snapshots preserve history | `/admin/categories` |

## Phase 5 — Maintenance staff ✅
| Requirement | Where |
|---|---|
| Admin-only staff creation (no self-registration): name, staff ID, mobile, email, initial or generated password, category, department, hostel, block, availability, account status | `/admin/staff`, `staff.service.js` |
| Edit, activate/deactivate (signs them out), reset password (temporary password shown once, forced change) | staff profile page |
| Staff profile, assigned & completed complaints, workload, performance (avg. resolution time, ratings, reopened) | `/admin/staff/:id` |
| Staff portal: dashboard cards (Assigned, In Progress, Completed + Awaiting review), My Assigned, In Progress, Completed Work | `/staff`, `/staff/assigned`, `/staff/in-progress`, `/staff/completed` |
| Complaint details: ticket, student name, location, category, problem, description, priority, images, assignment date, admin remarks | `/staff/complaints/:id` |
| Accept (acknowledges), start work, remarks, completion photos, mark completed → Admin Review + admins notified | `complaintActions.service.js` |
| Staff can only access their own assigned (or previously completed) complaints; no admin pages/APIs | enforced in `complaintDetail.js`, `complaints.query.js`, router role gate (tested) |

## Phase 6 — Hostel & QR management ✅
| Requirement | Where |
|---|---|
| Hostels: add, edit, view, activate/deactivate, occupancy | `/admin/hostels`, `/admin/hostels/:id` |
| Blocks: create, edit, activate/deactivate, delete when empty, view rooms & students | hostel page, `/admin/blocks/:id` API |
| Floors: create, edit, delete when empty | hostel page |
| Rooms: create (single or numbered range), edit number/capacity/notes/status, occupancy, details, complaint history, assignment history; unique per block | `/admin/rooms`, `/admin/rooms/:id` |
| Assign / transfer / vacate students (capacity checked) | room page, `/admin/students/:id` |
| Students directory with room status | `/admin/students` |
| QR codes: one per hostel, shown on the QR codes page (room codes are no longer listed there); download (labelled PNG poster), print (single or all), regenerate (old code stops working), activate/deactivate; new hostels get one automatically | `/admin/qr-codes`, `hostel_qr_codes` table (migration 003) |
| Room QR codes: still generated per room and managed from the room page | room page `QrCard` |

## Phase 7 — Notifications, feedback, reopening ✅
- **Student notifications:** submitted, reviewed, staff assigned, accepted, work started, completed, resolved, rejected, reopened, cancelled and important remarks.
- **Admin notifications:**
  - new complaint, with a separate high-priority and emergency type
  - overdue
  - staff completed
  - reopened
- **Staff notifications:** assigned, reassigned (to or away from them), priority changed, admin remark, cancelled, rework requested and approved.
- **Overdue monitor:** checks every 5 minutes (`OVERDUE_CHECK_MINUTES`) and alerts once per complaint. Changing the priority recalculates the deadline.
- **Delivery channels:** email is live for staff assignment and reassignment (see [Additions after the brief](#additions-after-the-brief)). SMS and WhatsApp can be added as more channels on `notification_deliveries`.
- **Feedback:** rating 1–5 plus comments after resolution, editable; Feedback page for students; admin feedback page with a summary.
- **Reopening:** requires a reason; it is stored in the status history, admins are notified, and admins can review and reassign.

## Phase 8 — Reports, audit logs ✅
- **Reports** (period presets or custom range, hostel filter, CSV export per table):
  - totals and pending
  - overdue, plus an overdue list
  - high priority and emergency
  - by category, hostel, block, room and priority
  - staff workload and completed work
  - average resolution time
  - monthly trends
  - reopened complaints
  - feedback ratings and comments
- **Admin audit log** (admin ID and name, action, record, previous/new values, IP, timestamp):
  - Covers complaint assignment and reassignment, priority, review, remarks, resolution, rework, rejection, cancellation and reopen.
  - Covers staff created, updated, activated/deactivated and password reset; category and problem changes; hostel, block, floor and room changes; student assignment, transfer and vacate; QR generate, regenerate, activate and deactivate; and settings.
  - Searchable by admin, action, record type and date. Append-only (database trigger).
- **System settings:** target resolution hours per priority and the photo limit, shared by all admins and audited.

---

## Decisions log
- **Ports.** API on **4000** (macOS uses 5000 for AirPlay), web on 5173. Vite proxies `/api`, so the refresh cookie stays first-party.
- **Sign-in identifier.** One sign-in form accepts an email, register number, staff ID or admin ID; the server decides the role.
- **Complaint snapshots.** Complaints store copies of `category_name` / `problem_title`, so catalogue edits never rewrite history.
- **"Other Problem".** It is an ordinary predefined problem with `is_other = true` in every category, and new categories get one automatically.
- **Verification email.** Students must register with the **college email on their roster record**; the code is sent there.
- **Student summary groups.**
  - Pending: submitted, reviewed, assigned, accepted, reopened.
  - In progress: in_progress, completed, admin_review.
  - Resolved: resolved.
  - Closed: rejected, cancelled.
- **Admin dashboard groups.**
  - Pending: submitted, reviewed, reopened.
  - Assigned: assigned, accepted.
  - Completed: completed, admin_review (awaiting approval).
- **Completed vs. Admin Review.** When staff mark work done, the status history records "Completed" (by staff) and then "Admin Review" (by the system). Only an admin can move it to Resolved, or send it back for rework.
- **Assignments.**
  - An assignment stays open through resolution.
  - Reassigning, rejecting or cancelling ends it.
  - Staff keep read-only access to work they completed, even after the complaint is reassigned.
- **Remark visibility.**
  - `all` is seen by student, staff and admins; `staff_admin` hides the remark from the student; `admin_only` is an internal note.
  - Staff remarks are visible to the student.
- **Dev code on screen.** `DEV_SHOW_OTP=true` shows the registration code on screen in development. The API refuses to start in production with it on.
- **Photo metadata.** Photos are capped by `system_settings.complaints.max_images`. ⚠️ EXIF metadata, including phone location, is not stripped yet; re-encode uploads before production.
- **Email delivery.** `EMAIL_TRANSPORT=console` prints emails to the API log, which is the default for development. `EMAIL_TRANSPORT=smtp` sends real email using the `SMTP_*` settings in `server/.env`. Addresses on reserved domains such as `@example.com` are never sent; they are logged as skipped. ⚠️ Production still needs real SMTP credentials before password reset and registration codes can reach users.
- **Assignment emails are queued, not sent inline.** The delivery row is written in the same transaction as the assignment, and a worker sends it after commit. A slow or failing mail server therefore never blocks or rolls back an admin action.

---

## Additions after the brief
- **Hostel QR codes** (migration `003_hostel_qr_codes.sql`, added 2026-12-01):
  - One active code per hostel, with a partial unique index on rows that are not revoked.
  - Existing hostels got a code when the migration ran, and new hostels get one automatically.
  - Students open `/register/h/:token`, then pick their block, floor and room.
  - Room codes (`/register/r/:token`) still work and are managed from the room page.
- **Real email delivery:**
  - SMTP transport through nodemailer, checked at startup (`verifyEmailTransport`).
  - `npm run email:test -- you@address` sends a test email.
  - Comments in `.env.example` explain Gmail App Password setup.
- **Assignment emails:**
  - Notification types listed in `EMAIL_NOTIFICATION_TYPES` (`notifications.service.js`) are `complaint.assigned_to_you` and `complaint.reassigned_to_you`.
  - Each queues a `notification_deliveries` row.
- **Email delivery worker** (`jobs/emailDeliveryWorker.js`):
  - Polls every `EMAIL_POLL_SECONDS` (default 5).
  - Claims rows with `FOR UPDATE SKIP LOCKED`, so it is safe with more than one API process.
  - Retries with a growing delay and marks a row `failed` after 5 attempts.
  - Tested in `email-delivery.test.js`.
- **DSU branding:** the client shows the Dhanalakshmi Srinivasan University crest (`client/public/dsu-logo.png`) and the product name "DSU Help Desk" on the login screen, sidebar, QR posters and print sheets.
- **Admin team list:** `GET /api/admin/admins` (read-only) is shown on the Settings page.

## Student management and bulk Excel import ✅ (2026-12-06)
Details: [STUDENT_IMPORT.md](STUDENT_IMPORT.md), [FIELD_MAPPING.md](FIELD_MAPPING.md), [VALIDATION_RULES.md](VALIDATION_RULES.md), [STUDENTS_API.md](STUDENTS_API.md).
- **Migration `006_student_management_import.sql`** (additive):
  - New tables: `academic_departments` (seeded from existing department names), `student_import_sessions` and `student_import_rows`.
  - Optional roster columns: course, batch, dates, alternate mobile, allocated room and bed, source, import session, created/updated by, deactivation.
  - Matching columns on `students`.
- **Roster model:** "Add student" and Excel import create roster entries only. Students still activate through QR + email OTP. No passwords are created, no emails are sent, and nothing is marked verified. An allocated room reserves a bed, and QR registration of that student is pinned to it.
- **Import engine** (`modules/student-import/`):
  - Parsing with SheetJS 0.20.3: macros, passwords and zip bombs are refused, and formulas are never evaluated.
  - Deterministic alias mapping; fuzzy matches are suggestions only.
  - Per-field normalisation and validation, with relationships resolved without creating anything.
  - Duplicate modes skip, update and strict_new.
  - Preview with corrections and exclusions; strict or valid-only import; idempotent confirm.
  - Background processing with recovery, retry, compensating rollback, history and audit.
- **Students page:**
  - Summary cards and registration, location and academic filters.
  - Sortable columns with column visibility and row actions.
  - Add/edit modal with dependent hostel → block → floor → room drop-downs.
  - Roster entry page, Academic departments dialog, and export (Excel, CSV, PDF; 8 report types).
- **Student detail:** Edit details, new fields, complaint statistics and the "Added via" badge.
- **Student Analytics** (Reports & Analytics, admin and warden): 14 KPIs and 9 charts. A "Student Summary Report" PDF type works for manual and scheduled reports (aggregates only).
- **Tests:** `server/tests/student-import.test.js` (38 tests). The full suite is 178/178.


---

## Dynamic outpass workflow (2026-12-09) — done

- AD role + portal (`/ad`), AD assignments (by school), admin AD user list, `Pending AD` / `Pending Emergency` lists.
- University Calendar (admin): month grid of effective day types, entries list with search/filters, add/edit, enable/disable, soft remove; audited.
- Workflow engine with stored snapshot per request (day type, rule, workflow, policy version); calendar changes never re-route submitted requests.
- Emergency requests: HIGH_PRIORITY first in queues, authorized roles configurable in Outpass Policies, remarks required, bypass recorded, student sees approver contacts.
- Apply form: Normal/Emergency, live day-type + route preview. Dashboards: AD cards; emergency / holiday / working-day counts for every approver and the warden.
- PDF and timeline reflect the actual route (skipped / bypassed stages).
- Known limits: a submitted request's date can't be edited (cancel and re-apply; the DB guard blocks it), so "material change requires re-approval" is enforced by immutability. Rejections keep per-stage `REJECTED_BY_*` statuses.

---

## Open items (as of 2026-12-04)

**Before production**
- [ ] ⚠️ Strip photo EXIF data, including GPS location, by re-encoding uploads.
- [ ] ⚠️ Configure real SMTP credentials. Password reset and registration codes depend on it.
- [ ] Set `NODE_ENV=production`, a strong `JWT_ACCESS_SECRET`, `COOKIE_SECURE=true` and `TRUST_PROXY`, and keep `DEV_SHOW_OTP=false`. The API refuses to start otherwise.
- [ ] Load the real college roster into `student_registry`, and real hostels, blocks and rooms instead of the demo seed.

**Documentation that is out of date**
- [ ] README says "72 tests across five files"; it is now 83 across six (the `email-delivery.test.js` file is missing from the list).
- [ ] README "Trying QR registration" still says QR images arrive in Phase 6, and describes room codes only. The hostel code is now the main one.
- [ ] README describes email as console-only; SMTP is now supported.
- [ ] `docs/DATABASE.md` lists migrations 001–002 only. Add `003_hostel_qr_codes.sql` and the `hostel_qr_codes` table.

**Local setup state of this copy**
- [ ] Not a git repository. Run `git init` before further changes so work can be tracked.
- [ ] Dependencies are not installed (`npm run install:all`).
- [ ] There is no `server/.env` yet. Copy it from `.env.example`, then run `npm run db:setup`.
