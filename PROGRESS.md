# Implementation progress

Tracks every requirement from the project brief. ✅ done · ⚠️ done with a noted limitation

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

**Verification.**
- 72 API integration tests (`npm test`) cover:
  - auth
  - registration
  - the full complaint lifecycle
  - role boundaries
  - admin management
  - QR codes
  - settings, reports and audit logs
- Browser checks drove the whole lifecycle across all three portals, plus every admin page, with no console errors.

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
- **Delivery channels:** `notification_deliveries` and the service layer are ready for email, SMS and WhatsApp senders.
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
- **Email delivery.** ⚠️ Emails use the console transport. Configure a real provider in `integrations/email` before relying on password reset or registration codes in production.
