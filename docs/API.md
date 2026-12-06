# API reference

Base URL: `/api`. Every response uses one envelope:

```json
{ "success": true, "data": …, "message": "…", "meta": { "page": 1, "pageSize": 25, "total": 120 } }
{ "success": false, "error": { "code": "INVALID_TRANSITION", "message": "…", "details": { "fields": { "reason": "…" } } } }
```

Authentication is a short-lived bearer access token (from `POST /auth/login` or `/auth/refresh`) plus an http-only refresh cookie. Every request checks that the session is still live, so logout and deactivation take effect immediately.

## Status codes

| Code | Meaning |
|---|---|
| 401 | Not signed in, or the session has expired |
| 403 | Wrong role for this API, or `ACTION_NOT_ALLOWED` (the role can never perform this action) |
| 404 | Not found **or outside the caller's scope** (a warden asking for another hostel's complaint gets 404, not 403) |
| 409 | Conflict, e.g. `INVALID_TRANSITION` (the action is allowed for the role but not in the current status), `REOPEN_WINDOW_CLOSED`, `ENFORCEMENT_DISABLED` |
| 422 | Validation failed; `error.details.fields` maps field → message |
| 429 | Rate limited (sign-in, registration) |

## Roles and portals

| Role | API prefix | Scope |
|---|---|---|
| `admin` | `/admin`, `/manage` | Everything |
| `warden` | `/manage` | Complaints and students in the hostels / blocks assigned to them. Nothing if none are assigned |
| `estate_manager` | `/manage` | Their departments / hostels; everything if none are assigned |
| `supervisor` | `/manage` | Complaints routed to them (`supervisor_id`); can assign only their departments' staff |
| `staff` | `/staff` | Complaints assigned to them |
| `student` | `/student` | Their own complaints |

## Complaint lifecycle

```
submitted → reviewed (Under Review) → assigned → accepted → in_progress → completed
  → admin_review (Pending Verification) → resolved (supervisor verified the work)
  → verified (student confirmed) → closed
resolved / verified / closed → reopened (same token) → assigned …
submitted / reviewed / reopened → rejected | cancelled
```

Who can do what is defined in one place, `server/src/modules/complaints/workflow.js`. Each complaint response carries `actions`, the list of actions the caller may perform now; the UI shows only those.

## Auth — `/auth`

| Method | Path | Notes |
|---|---|---|
| POST | `/login` | `{ identifier, password }`. The identifier may be an email, register number, staff ID, admin ID or employee ID. Every attempt is recorded in `login_attempts` |
| POST | `/refresh` | Rotates the refresh cookie and returns a new access token |
| POST | `/logout` | Revokes the session |
| GET | `/me` | The current profile (role, scopes for managers, lifecycle fields for students) |
| POST | `/change-password` | Required before anything else when `mustChangePassword` is true |
| POST | `/forgot-password`, `/reset-password` | Email reset link flow |

## Student — `/student`

| Method | Path | Notes |
|---|---|---|
| GET | `/dashboard` | Summary counts and recent complaints |
| GET | `/complaint-options` | Categories (with `requiresStateClassification`), problems, `stateClassifications`, upload limits, and `restriction: { restricted, reason }` for the signed-in student |
| POST | `/complaints` | Multipart: `categoryId`, `problemId`, `customProblem?`, `description?`, `priority`, `stateClassificationId` (required for Food), `images[]`. Returns the complaint; message "Complaint submitted successfully. Your complaint token is HHD-YYYY-NNNNNN." Restricted students may still raise emergency complaints |
| GET | `/complaints` | Own complaints, filterable and paginated |
| GET | `/complaints/track?ticket=` | Look up an own complaint by token |
| GET | `/complaints/:id` | Detail with timeline, remarks, photos, reopen cycles, `actions` |
| POST | `/complaints/:id/confirm` | `{ comments? }`. The student confirms the fix: `resolved` → `verified` |
| POST | `/complaints/:id/reopen` | Multipart `{ reason, images[]? }` within the reopen window. Keeps the same token |
| POST | `/complaints/:id/feedback` | `{ rating 1–5, comments? }` |
| GET | `/feedback` | Feedback overview |
| PATCH | `/profile` | `{ mobile }` |
| POST | `/room/link` | Link a room from a QR code |

## Staff — `/staff`

| Method | Path |
|---|---|
| GET | `/dashboard`, `/complaints`, `/complaints/:id` |
| POST | `/complaints/:id/accept`, `/start`, `/remarks`, `/photos`, `/complete` (`complete` sends the complaint to Pending Verification; staff never resolve) |

## Complaint console — `/admin/complaints` (admin) and `/manage/complaints` (all console roles)

Both prefixes serve the same handlers; the server applies the caller's scope and permissions.

| Method | Path | Body | Roles |
|---|---|---|---|
| GET | `/` | Filters: `search, group, status, priority, categoryId, problemId, staffId, hostelId, blockId, roomId, departmentId, supervisorId, stateClassificationId, from, to, overdue, unassigned, escalated, reopened, noSupervisor, sort, page, pageSize` | all |
| GET | `/lookups` | Categories, hostels, staff (supervisors: own departments only), departments, state classifications, supervisors | all |
| GET | `/:id` | Detail with `actions` | all |
| POST | `/:id/review` | `{ note? }` | admin, warden, estate manager, supervisor |
| POST | `/:id/forward` | `{ departmentId?, supervisorId?, note? }` | admin, warden, estate manager |
| POST | `/:id/assign` | `{ staffId, note? }` | admin, supervisor |
| POST | `/:id/priority` | `{ priority, note? }` | admin, warden, estate manager, supervisor |
| POST | `/:id/remarks` | `{ body, visibility: all \| staff_admin \| admin_only, isImportant? }` | admin, warden, estate manager, supervisor |
| POST | `/:id/approve` | `{ note? }` verify the work → `resolved` | supervisor, estate manager, admin |
| POST | `/:id/rework` | `{ note }` | supervisor, estate manager, admin |
| POST | `/:id/close` | `{ note? }` (from resolved or verified; the auto-close job also closes) | admin, warden, estate manager, supervisor |
| POST | `/:id/escalate` | `{ reason }` raises `escalationLevel` | admin, warden, estate manager, supervisor |
| POST | `/:id/reject` | `{ reason }` | admin, warden (before assignment) |
| POST | `/:id/cancel` | `{ reason }` | admin |
| POST | `/:id/reopen` | `{ reason }` | admin |

The authoritative role list for each action is `ACTIONS` in `workflow.js`. The table above is a summary.

## Shared management — `/manage`

| Method | Path | Roles |
|---|---|---|
| GET | `/dashboard` | all console roles. Cards, charts, urgent and oldest-open lists, `scope`; `teamWorkload` (supervisor, estate manager, admin), `complaintLimits` (warden, admin), `attention` (admin) |
| GET | `/supervisors?departmentId=` | all console roles |
| GET | `/students`, `/students/:id` | admin, warden (own hostels) |
| POST | `/students/:id/recommend-deactivation` | warden: `{ reason, academicStatus? }` |
| GET | `/complaint-limits` | admin, warden. `period=daily\|weekly\|monthly\|custom&from&to`, `hostelId, blockId, categoryId, search, status, sort`, `format=csv` |
| POST | `/complaint-limits/students/:id/review` | admin, warden: `{ periodStart, periodEnd, count, limit, status: reviewed\|no_action\|follow_up\|genuine_issue, notes? }` |

## Admin — `/admin`

### People and scopes
| Method | Path | Notes |
|---|---|---|
| GET, POST | `/users` | Admin / warden / estate manager / supervisor accounts. Create body: `{ role, fullName, email, mobile?, employeeCode, designation?, password?, hostelScopes: [{hostelId, blockId?}], departmentIds: [] }`; returns a one-time `temporaryPassword` |
| GET, PATCH | `/users/:id` | Role cannot be changed |
| POST | `/users/:id/status` | `{ isActive }`; deactivation signs the user out |
| POST | `/users/:id/reset-password` | Returns a one-time `temporaryPassword` |
| GET | `/supervisors` | |
| GET, POST, PUT | `/staff`, `/staff/:id`, `/staff/:id/status`, `/staff/:id/reset-password` | Maintenance staff |
| GET | `/admins` | Admin team |
| GET | `/login-attempts` | `success, search, from, to` |

### Students and lifecycle
| Method | Path | Notes |
|---|---|---|
| GET | `/students`, `/students/:id` | Filters: `search, hostelId, blockId, floorId, roomId, roomStatus, accountStatus (incl. awaiting_registration), academicStatus, admissionYear, restricted, lifecycle=graduating, registration=registered\|pending\|all, department, academicYear, batch, source, sort, order`. Default `registration=registered` |
| GET | `/students/summary`, `/students/form-options`, `/students/room-options`, `/students/export` | Directory counts; drop-down data; rooms with free beds; CSV/XLSX/PDF exports (8 report types) |
| POST | `/students` | Add a roster entry (no account, password or email) |
| GET, PATCH | `/students/roster/:id` | Roster entry awaiting QR registration |
| POST | `/students/roster/:id/status` | `{ active, reason }`, deactivate or re-activate (never deleted) |
| PATCH | `/students/:id` | Edit a registered student (`confirmEmailChange` needed to change the email) |
| GET, POST, PATCH | `/academic-departments`, `/academic-departments/:id` | Controlled department list with codes and aliases |
| * | `/student-imports/…` | Bulk import: upload, mapping, validation, rows, confirm (202), cancel, retry, rollback, reports. See [STUDENTS_API.md](../STUDENTS_API.md) |
| POST | `/students/:id/deactivate` | `{ reason, academicStatus? }`; records and complaints are kept |
| POST | `/students/:id/reactivate` | `{ reason, academicStatus? }` |
| POST | `/students/:id/status` | `{ status: active\|inactive\|suspended\|deactivated, reason }` |
| PATCH | `/students/:id/academic` | `{ course?, department?, academicYear?, admissionYear?, expectedGraduationDate?, actualGraduationDate?, academicStatus?, reason? }` |
| POST | `/students/bulk-deactivation/preview` | `{ graduationBefore?, admissionYear?, academicYear?, academicStatusFilter?, hostelId?, studentIds? }`. Changes nothing |
| POST | `/students/bulk-deactivation` | `{ studentIds, reason, academicStatus?, confirm: true }`. One transaction, one batch id |
| POST | `/students/:id/transfer`, `/students/:id/vacate` | Room moves |
| GET | `/deactivation-requests` | `status=pending\|approved\|rejected\|all` |
| POST | `/deactivation-requests/:id/decision` | `{ decision: approve\|reject, note? }` |
| GET | `/complaint-limits` | As `/manage`, all hostels |
| POST | `/complaint-limits/students/:id/review` | As `/manage` |
| POST | `/complaint-limits/students/:id/restrict`, `/unrestrict` | `{ reason }`. Only when the restriction policy is enabled in settings; emergency complaints are always accepted |

### Catalogue and structure
| Method | Path |
|---|---|
| GET, POST, PATCH, DELETE | `/departments`, `/departments/:id` (delete is blocked while complaints use it) |
| GET, POST, PATCH | `/state-classifications`, `/state-classifications/:id` |
| GET, POST, PUT, PATCH, DELETE | `/categories…`, `/problems/:id` (category body adds `departmentId`, `requiresStateClassification`) |
| … | `/hostels…`, `/blocks…`, `/floors…`, `/rooms…`, `/qr-codes…` |

### Reports, email and settings
| Method | Path | Notes |
|---|---|---|
| GET | `/dashboard`, `/reports`, `/feedback`, `/audit-logs`, `/audit-logs/filters` | Interactive analytics |
| GET, PUT | `/settings` | Groups: `slaHours, maxImages, autoClose, reopenWindowDays, complaintLimits, reportSchedule, emailEvents, studentLifecycle, staffSpecializations`. Send only the groups to change; object groups are merged |
| GET | `/monthly-reports` | Paginated list |
| GET | `/monthly-reports/preview?from&to&hostelId` | Compute without saving |
| POST | `/monthly-reports` | `{ from, to, hostelId?, sendEmail? }` manual report (never replaces the scheduled one) |
| GET | `/monthly-reports/:id` | Data plus delivery and download history |
| GET | `/monthly-reports/:id/download?format=pdf\|csv` | Recorded in download history |
| POST | `/monthly-reports/:id/email` | Queues a new batch to all active admins plus recipients |
| POST | `/monthly-reports/:id/deliveries/:deliveryId/retry` | |
| GET, POST, PATCH, DELETE | `/monthly-reports/recipients…` | Extra report recipients |
| GET | `/email-deliveries` | Outbox: `status, type, search, from, to`; returns `{ items, summary }`. Message bodies are never returned |
| POST | `/email-deliveries/:id/retry`, `/email-deliveries/retry-failed` | |

## Reports & Analytics — `/reports`

Analytics dashboards, detailed reports, PDF generation, report history, schedules and email settings for the four console roles (staff: `/reports/staff`, own figures only). Full reference, permissions and formulas: [REPORTS_API.md](../REPORTS_API.md). Student analytics: `GET /reports/students` (aggregates only; report type `students`), see [STUDENTS_API.md](../STUDENTS_API.md).

## Other

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | Liveness and DB check |
| GET | `/notifications`, `/notifications/unread-count` | Every signed-in role |
| POST | `/notifications/:id/read`, `/notifications/read-all` | |
| GET | `/files/complaint-images/:id?…` | HMAC-signed, expiring photo links |
| GET, POST | `/registration/…` | QR registration with roster check and email code |

## Emails sent

When a complaint is submitted, Admin, Warden (for that hostel) and Estate Manager are emailed through the outbox, with subject `New Hostel Complaint | <token> | <category>` and the body format from the brief. Recipient addresses come from the user accounts; none are hard-coded. Each email is sent at most once (`notifications.dedupe_key`), retried with back-off up to `EMAIL_MAX_ATTEMPTS`, and visible in **Admin → Email Outbox**. Settings → Email notifications decides which other events also email.

## Mapping from the brief's proposed endpoints

The brief allowed reusing existing equivalents instead of adding conflicting routes. Role-prefixed paths are used because authorization is applied once per prefix.

| Proposed | Implemented as |
|---|---|
| `GET /api/students`, `/api/students/:id` | `GET /api/admin/students…` (admin) · `GET /api/manage/students…` (warden, scoped) |
| `POST /api/students/:id/deactivate`, `/reactivate` | `POST /api/admin/students/:id/deactivate`, `/reactivate` |
| `POST /api/students/bulk-deactivate` | `POST /api/admin/students/bulk-deactivation/preview`, then `POST /api/admin/students/bulk-deactivation` |
| `GET /api/students/complaint-limit-exceeded` | `GET /api/{admin,manage}/complaint-limits?status=exceeded` |
| `GET /api/reports/monthly`, `POST /api/reports/generate` | `GET /api/admin/monthly-reports`, `POST /api/admin/monthly-reports` |
| `GET /api/reports/:id/download`, `POST /api/reports/:id/send` | `GET /api/admin/monthly-reports/:id/download`, `POST /api/admin/monthly-reports/:id/email` |
| `GET /api/analytics/dashboard` | `GET /api/admin/dashboard`, `GET /api/manage/dashboard` |
| `GET /api/analytics/hostel-wise`, `category-wise`, `staff-performance` | `GET /api/admin/reports?from&to` (all breakdowns in one call) and the monthly report data |
| `GET/PATCH /api/settings/complaint-limits` | `GET /api/admin/settings`, `PUT /api/admin/settings { complaintLimits }` |
| `GET/PATCH /api/settings/report-recipients` | `/api/admin/monthly-reports/recipients` (CRUD) |
| `GET /api/settings/state-classifications` | `GET /api/admin/state-classifications`; students get them from `GET /api/student/complaint-options` |
