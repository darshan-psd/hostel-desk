# Hostel Help & Maintenance Desk

A web application for college hostels. Students report problems (maintenance, Food, Laundry, safety…). Wardens, the estate manager and department supervisors manage them, maintenance staff fix them, and the hostel coordinator (admin) oversees everything. Each of the six roles has its own portal.

> **Status:** the original 8 phases and the six-role upgrade are implemented. See [PROGRESS.md](PROGRESS.md), [CHECKLIST.md](CHECKLIST.md) (what is tested), [PLAN.md](PLAN.md), [docs/API.md](docs/API.md) and [docs/DATABASE.md](docs/DATABASE.md).


## What it does

| Portal | Highlights |
|---|---|
| **Student** (`/student`) | <ul><li>Register once by scanning the room QR code: details are checked against the college roster, then a code is sent to the college email.</li><li>Raise complaints (category → problem, priority, photos).</li><li>My Complaints, Track Complaint (progress stepper + timeline), Complaint History.</li><li>Notifications, feedback (rating), reopen if not fixed, profile.</li></ul> |
| **Admin** (`/admin`), shared by 3 admin accounts | <ul><li>Dashboard: 8 clickable cards and 7 charts.</li><li>Complaint management: search, 10+ filters, CSV export.</li><li>Actions: review, assign/reassign, priority, remarks with visibility, approve/rework, reject, cancel, reopen.</li><li>Management: staff accounts, students, hostels → blocks → floors → rooms, room assignments and transfers, QR codes (download/print/regenerate), categories and problems.</li><li>Feedback, reports, audit log, settings.</li><li>Management users (wardens, estate managers, supervisors with scopes), departments and Food sections, student lifecycle (deactivate, bulk, requests), monthly reports (PDF/CSV, scheduled email), email outbox, login activity.</li></ul> |
| **Warden** (`/warden`) | <ul><li>Dashboard and complaints for their hostel / blocks only.</li><li>Review, forward, escalate, reject, close, remarks.</li><li>Students of their hostel; recommend deactivation to the admin.</li></ul> |
| **Estate Manager** (`/estate`) | <ul><li>Campus-wide (or department-scoped) dashboard with department performance, escalations and team workload.</li><li>Forward, escalate, verify, close.</li></ul> |
| **Supervisor** (`/supervisor`) | <ul><li>Complaints routed to their departments.</li><li>Assign their department's staff, verify completed work or request rework, close.</li></ul> |
| **Maintenance staff** (`/staff`) | <ul><li>Only their assigned complaints.</li><li>Accept, start work, remarks, completion photos.</li><li>Mark completed → goes to admin review.</li><li>In Progress and Completed Work lists, notifications.</li></ul> |

**DSU GatePass** adds student outpasses: Student → Mentor → HOD → Dean → warden informed → the student generates the official PDF. Mentors, HODs and deans have their own portals (`/mentor`, `/hod`, `/dean`). See [docs/outpass/](docs/outpass/).

## Tech stack

| Layer    | Technology |
|----------|------------|
| Frontend | React 19, Vite 8, JavaScript/JSX, Tailwind CSS 4, React Router 7, Axios, Lucide React, Recharts |
| Backend  | Node.js, Express 5, REST, Zod validation |
| Database | PostgreSQL (13+) via `pg`, plain-SQL migrations |
| Auth     | JWT access tokens + rotating httpOnly refresh-token cookie, bcrypt password hashing, role-based access control |

## Prerequisites

- **Node.js 20.19+ or 22.12+** (required by Vite 8)
- **PostgreSQL 13+**, running locally or reachable over the network

## Quick start

```bash
# 1. Install dependencies (root, server and client)
npm run install:all

# 2. Configure the API
cp server/.env.example server/.env
#    then edit server/.env:
#      DATABASE_URL       → your PostgreSQL connection string
#      JWT_ACCESS_SECRET  → a long random string, e.g. the output of:
#        node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Create the database, apply migrations and load demo data
npm run db:setup

# 4. Start the API (http://localhost:4000) and the web app (http://localhost:5173)
npm run dev
```

Open **http://localhost:5173**.

### Demo accounts

Running `npm run db:setup` (or `npm run db:seed:demo`) creates:

| Role | Sign in with | Password | Notes |
|------|--------------|----------|-------|
| Admin | `admin1@example.com` / `admin2@…` / `admin3@…` | `Admin@12345` | Must choose a new password at first sign-in |
| Student | `22CSE1001` (or `priya.sharma@example.com`) | `Demo@12345` | Linked to Nilgiri Girls Hostel · Block A · Room 101 |
| Staff | `STF-E01`, `STF-P01`, `STF-N01`, `STF-F01`, `STF-C01`, `STF-K01`, `STF-L01`, `STF-S01` | `Demo@12345` | Electrical, Plumbing, Wi-Fi, Furniture, Cleaning, Food, Laundry, Security |
| Warden | `WRD-NGH`, `WRD-ABH` | `Demo@12345` | Nilgiri Girls Hostel / Aravali Boys Hostel |
| Estate Manager | `EST-01` | `Demo@12345` | All departments |
| Supervisor | `SUP-MNT`, `SUP-FOOD`, `SUP-SVC` | `Demo@12345` | Maintenance / Food / Laundry, Security and General |
| Student | `21ITE1007` | `Demo@12345` | Aravali Boys Hostel; expected graduation this year (lifecycle demo) |
| Mentor, HOD, Dean | `MEN-CSE`, `MEN-IT`, `HOD-CSE`, `HOD-IT`, `DEAN-SET` | `Demo@12345` | Outpass approvers for CSE and IT |

Users can sign in with an **email, student register number, staff ID, admin ID or employee ID**. The app sends each user to their own portal (`/student`, `/staff`, `/admin`, `/warden`, `/estate`, `/supervisor`).

The demo data also includes 2 hostels, 3 blocks, 36 rooms (each with a QR code) and an 8-student college roster used to verify registrations. Change the default passwords via `SEED_*` in `server/.env`.

### Trying QR registration

Each room has its own QR code. Until Phase 6 adds QR images to the Admin Portal, print each room's registration link with:

```bash
npm run qr:links
```

1. Open a room's link, such as Room G01 in Aravali Boys Hostel, Block A. The hostel, block and room are filled in and locked.
2. Register as any **unregistered** student from the demo roster. The details must match the college record:

   | Register no. | Full name | Department | Year | College email |
   |---|---|---|---|---|
   | `23MEC1003` | Karthik Reddy | Mechanical Engineering | 2nd | karthik.reddy@example.com |
   | `23CSE1004` | Ananya Iyer | Computer Science and Engineering | 2nd | ananya.iyer@example.com |
   | `22ECE1002` | Rahul Nair | Electronics and Communication Engineering | 3rd | rahul.nair@example.com |
   | `24EEE1005` | Mohammed Faisal | Electrical and Electronics Engineering | 1st | mohammed.faisal@example.com |

3. Enter the 6-digit code sent to the college email. With `DEV_SHOW_OTP=true` in `server/.env` (development only), the code is also shown on screen. Either way it is printed in the API terminal.
4. The account is created, linked to the room, and the student lands on their dashboard. From then on they sign in normally, with no QR code needed.

To test on a phone on the same Wi-Fi:
1. Run the web app with `npm run dev:client -- --host`.
2. Set `APP_PUBLIC_URL=http://<your-computer's-LAN-IP>:5173` in `server/.env`, then re-run `npm run qr:links`.

### Email in development

`EMAIL_TRANSPORT=console` **prints** emails (password reset links, registration codes) to the API terminal instead of sending them.

## Scripts (run from the repository root)

| Command | What it does |
|---------|--------------|
| `npm run dev` | API (watch mode) + Vite dev server together |
| `npm run db:create` | Create the database named in `DATABASE_URL` if it doesn't exist |
| `npm run db:migrate` | Apply pending SQL migrations |
| `npm run db:seed` | Load reference data: settings, categories/problems, the 3 admins |
| `npm run db:seed:demo` | Reference data + demo hostels, rooms, staff, roster and a student |
| `npm run db:setup` | `db:create` + `db:migrate` + `db:seed:demo` |
| `npm run db:reset` | **Deletes all data and uploaded files**, then re-migrates and re-seeds (disabled in production) |
| `npm run qr:links` | Print each room's QR registration link (development helper) |
| `npm test` | API integration tests against a separate `*_test` database |
| `npm run lint` | ESLint for the client |
| `npm run build` | Production build of the client into `client/dist` |
| `npm start` | Start the API without watch mode |
| `cd server && npm run db:backup` | `pg_dump` the database to `server/backups/` (git-ignored). Set `PG_DUMP=/path/to/pg_dump` if the default one is older than the server |
| `cd server && npm run jobs:run` | Run the background jobs once (overdue, auto-close, graduation check, monthly report, report delivery). For cron when `JOBS_ENABLED=false` |

Every seed script is idempotent, so re-running one never duplicates rows.

## Project structure

```
hostel_desk/
├── client/                      React + Vite single-page app
│   └── src/
│       ├── api/                 Axios instance (token refresh) + per-domain API modules
│       ├── components/
│       │   ├── ui/              Button, Input, Select, Modal, ConfirmDialog, DataTable, Pagination,
│       │   │                    SearchBar, Badge, Card, EmptyState, ErrorState, Dropdown, …
│       │   ├── dashboard/       StatCard
│       │   └── complaints/      StatusBadge, PriorityBadge
│       ├── config/              Sidebar navigation per portal
│       ├── constants/           Roles, complaint statuses & priorities
│       ├── context/             AuthProvider, ToastProvider
│       ├── features/            Feature modules (pages + feature components)
│       │   ├── auth/            Login, forgot/reset password, forced password change
│       │   ├── account/         Profile, change-password form
│       │   ├── student/ admin/ staff/   Portal pages
│       │   └── errors/          403 / 404
│       ├── hooks/               useAuth, useToast, useAsync, useDebounce, useDocumentTitle
│       ├── layouts/             AuthLayout, DashboardLayout (sidebar + top bar)
│       ├── routes/              Router, ProtectedRoute, GuestRoute
│       └── utils/
├── server/                      Express REST API
│   ├── scripts/                 db-create / db-migrate / db-seed / db-reset CLIs
│   ├── src/
│   │   ├── config/              env (validated with Zod), PostgreSQL pool + transactions
│   │   ├── constants/
│   │   ├── db/
│   │   │   ├── migrations/      001_initial_schema.sql, …
│   │   │   ├── seeds/           core + demo seed data
│   │   │   └── migrator.js
│   │   ├── integrations/email/  Pluggable email transport (console for now)
│   │   ├── middleware/          authenticate, authorize, validate, rate limiters, error handler
│   │   ├── modules/<domain>/    *.routes.js → *.controller.js → *.service.js → *.repository.js
│   │   ├── routes/              API composition and per-role routers
│   │   ├── utils/
│   │   ├── app.js               Express app
│   │   └── server.js            HTTP server + graceful shutdown
│   ├── storage/uploads/         Uploaded images (outside any public folder)
│   └── tests/                   node:test + supertest integration tests
├── docs/DATABASE.md             Schema reference
└── PROGRESS.md                  Requirement tracker by phase
```

## Architecture notes

**API layout.** URLs are grouped by role, and each group's role check is applied once at the router:

| Prefix | Access |
|--------|--------|
| `/api/health` | public |
| `/api/auth/*` | sign in, refresh, logout, forgot/reset password (public); `/me`, `/change-password` (signed in) |
| `/api/registration/*` | public: QR room look-up, identity verification, account creation |
| `/api/files/*` | signed, expiring links to private files (complaint photos) |
| `/api/notifications/*` | any signed-in user, own notifications only |
| `/api/manage/*` | admin, warden, estate manager, supervisor: dashboard, complaints (+ actions), supervisors; students (admin, warden). Results are limited to the caller's scope |
| `/api/admin/*` | admins only: dashboard, complaints (+ actions), staff, students, hostels/blocks/floors, rooms, QR codes, categories/problems, feedback, reports, audit logs, settings |
| `/api/student/*` | students only: dashboard, complaint options, own complaints (+ reopen, feedback, track), profile, room linking |
| `/api/staff/*` | maintenance staff only: dashboard, assigned complaints (+ accept, start, remarks, photos, complete) |

**Complaint lifecycle.** All status rules live in `server/src/modules/complaints/workflow.js`:

```
Submitted → Under Review → Assigned → Accepted → In Progress → Completed → Pending Verification
  → Resolved (supervisor verified) → Verified (student confirmed) → Closed
(Rejected / Cancelled end it early; Reopened keeps the same token and sends it back to the queue)
```

New complaints go to the category's department and that department's default supervisor. The token format is `HHD-YYYY-NNNNNN`.

How actions run:
- Every action locks the complaint row.
- It checks the role and the current status.
- The status history, notifications and admin audit entry are written in the same transaction.
- Staff completion always lands in **Pending Verification**. The supervisor (or estate manager / admin) verifies it or sends it back for rework.

**Background jobs.** `server/src/jobs/scheduler.js` runs every `JOBS_INTERVAL_MINUTES` (default 5) under a PostgreSQL advisory lock, so several API instances never duplicate work:
- overdue alerts (per-priority targets in **Admin → Settings**)
- auto-close of verified or unconfirmed resolved complaints
- graduation alerts
- the monthly report: on the configured day (default the 1st, 06:00 Asia/Kolkata) the previous month's report is generated **once** and emailed with PDF and CSV attachments
- report email delivery

The notification email outbox is drained every `EMAIL_POLL_SECONDS`, with retries up to `EMAIL_MAX_ATTEMPTS`. Failures show in **Admin → Email Outbox**.

**Student identity verification** happens in two steps, all in `server/src/modules/registration/identityVerification.js`. That one file can be swapped for college SSO or SMS later.
- The register number, name, department and year must match the college roster (`student_registry`).
- A 6-digit code is emailed to the college address on that record.

Code limits:
- Codes are stored as keyed hashes and expire after 10 minutes.
- Each code allows 5 tries. A try is counted *before* the comparison, so parallel guesses can't exceed the limit.
- Resends have a 60-second cooldown and a cap per verification.
- Each register number gets at most 5 verifications per hour.

**Photos.** The server checks each file's real type from its bytes (JPG/PNG/WebP), not the name or browser-declared type. It enforces size and count limits and stores files under random names in `server/storage/uploads`, outside any public folder. Photos are only served through HMAC-signed links that expire after 60 minutes, issued after an access check.

Responses use one envelope: `{ success: true, data, message?, meta? }` or `{ success: false, error: { code, message, details? } }`. Validation errors return HTTP 422 with `details.fields = { fieldName: message }`.

**Authentication.**
- **Access token.** On sign-in the API returns a 15-minute access token (JWT), which the client keeps in memory only.
- **Refresh token.** A refresh token goes into an `httpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`.
  - It is rotated on every refresh.
  - Only its SHA-256 hash is stored in `auth_sessions`.
  - Replaying an old one revokes the whole session.
- **Session checks.** Every authenticated request also checks that its session is still live in the database. Logout, password changes and account deactivation therefore take effect immediately.
- **Failed sign-ins.** After 5 failed attempts the account locks for 15 minutes, and sign-in requests are rate-limited per IP.
- **Forced password change.** Accounts created with a temporary password (seeded admins, and later admin-created staff) can't call any role API until the password is changed. The server enforces this, not just the UI.

**Frontend auth.** On page load the app calls `/api/auth/refresh` to restore the session. Axios retries a request once after a 401 by refreshing; concurrent 401s share a single refresh request. Route guards are a convenience only, because the server enforces every permission.

## Testing

```bash
npm test   # server tests, then client tests (Vitest, client/tests)
```

The tests create (if needed) and **wipe** the database named in `TEST_DATABASE_URL`, plus `server/storage/test-uploads`. The name must end in `_test`, which protects your dev data. There are 114 tests across seven files (the five below, plus `email-delivery.test.js` and `six-roles.test.js`, which cover the roles, scopes, Food/Laundry routing, the full verify/confirm/close flow, reopen cycles, student lifecycle, management users, monthly reports, auto-close and the email outbox).

**`auth.test.js`:**
- sign-in by each identifier type
- lockout and deactivated accounts
- role enforcement and the forced password change
- refresh-token rotation and reuse detection
- logout revocation
- the full password-reset flow

**`registration.test.js`:**
- reading the room from a QR code, and rejecting invalid ones
- matching details against the roster, and the required college email
- full rooms and already-registered students
- the code flow, attempt lockout and resend limits
- room linking and profile editing

**`lifecycle.test.js`:**
- every status transition and the invalid ones
- role and assignment boundaries
- remark visibility
- notifications at each step
- audit entries
- feedback, reopen and reassign
- the overdue monitor and the notifications API

**`admin-management.test.js`:**
- categories and problems (including delete protection)
- staff accounts (temporary passwords, deactivation, reset)
- hostels, blocks, floors and rooms
- assign, transfer and vacate
- QR regenerate and on/off
- settings, dashboard, reports and audit logs

**`student-complaints.test.js`:**
- form options, ticket IDs, the status-history entry and admin notifications
- "Other Problem" handling and catalogue snapshots
- disguised, oversized and too many files
- signed and expiring photo links
- per-student data isolation and dashboard counts

## Production notes

- Set `NODE_ENV=production`, a strong `JWT_ACCESS_SECRET`, `COOKIE_SECURE=true` (serve over HTTPS) and `TRUST_PROXY` if behind a proxy. The API refuses to start in production with the example secret or insecure cookies.
- `npm run build`, then run the API with `SERVE_CLIENT=true` to serve `client/dist` from the same origin.
- Configure a real email transport before relying on password reset and registration codes (see `server/src/integrations/email`).
- Keep `DEV_SHOW_OTP=false`; the API refuses to start in production otherwise.
- Consider stripping photo EXIF data (location) by re-encoding uploads before going live.

### Upgrading an existing installation (six-role release)

1. **Back up:** `cd server && npm run db:backup`.
2. **Migrate:** `npm run db:migrate` applies `004_six_roles_workflow_reporting.sql`. It is additive: no data is dropped, and existing `HMD-…` tickets stay valid.
3. **Reference data:** `npm run db:seed` adds departments and Food sections and maps existing categories to departments. Existing accounts are never changed. Do **not** run `db:seed:demo` on production.
4. **Configure:**
   - Create the real wardens (with their hostels), estate manager and supervisors (with departments) under **Admin → Management Users**.
   - Set each department's default supervisor under **Admin → Departments**.
   - Review **Settings**: closing and reopen window, report schedule, email events and student lifecycle.
   - Add report recipients under **Monthly Reports**.
5. **Environment:** set `APP_TIMEZONE` (default `Asia/Kolkata`). Keep `JOBS_ENABLED=true` on at least one instance, or run `npm run jobs:run` from cron. The SMTP settings must be real for emails to send (see `server/.env.example`).
6. **Rollback:** restore the backup (see [docs/DATABASE.md](docs/DATABASE.md#backups-and-rollback)).

### Adding DSU GatePass to an existing installation

1. **Back up:** `cd server && npm run db:backup`.
2. **Migrate:** `npm run db:migrate` applies `008_outpass_gatepass.sql`, which only adds.
3. **Build and restart:** `npm run build` in the repository root, then restart the API. `JOBS_ENABLED=true` (or `npm run jobs:run` from cron) is needed for expiry and scheduled reports.
4. **Set `APP_PUBLIC_URL`** to the address users open. Email links use it.
5. **Create the approvers** and assign them, then run one application end to end: [docs/outpass/PLAN.md](docs/outpass/PLAN.md#what-has-to-happen-before-students-can-use-it).
6. **Rollback:** restore the backup, or see [docs/outpass/DATABASE.md](docs/outpass/DATABASE.md#rollback).
