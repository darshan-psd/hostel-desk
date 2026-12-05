# Database reference

PostgreSQL 13+. The schema is defined by the numbered files in [`server/src/db/migrations/`](../server/src/db/migrations/). Change it only by adding a new numbered migration, never by editing an applied one; the migration runner warns if an applied file's checksum changes.

| Migration | Adds |
|---|---|
| `001_initial_schema.sql` | Every table, constraint, index and trigger below |
| `002_registration_otp_context.sql` | `otp_verifications.context` (the server-verified registration details each code was issued for), `resend_count`, `last_sent_at` |
| `003_hostel_qr_codes.sql` | `hostel_qr_codes`: one live registration QR code per hostel (students choose block and room) |
| `004_six_roles_workflow_reporting.sql` | Six roles, departments and routing, Food state classifications, the extended lifecycle (`verified`, `closed`, reopen cycles, escalation), student account lifecycle, complaint-limit monitoring, login attempts, notification dedupe and monthly reports. **Additive only**: no table is dropped or truncated, and existing `HMD-…` tickets stay valid |

## Entity overview

```
users ─┬─ admins              (1:1, role = 'admin')
       ├─ management_staff    (1:1, role = warden | estate_manager | supervisor)
       │     ├─ management_hostel_scopes      (hostel or block a warden / estate manager covers)
       │     └─ management_department_scopes  (departments a supervisor / estate manager covers)
       ├─ students            (1:1, role = 'student') ── student_registry (college roster)
       │     ├─ student_account_history        (append-only lifecycle events)
       │     ├─ student_deactivation_requests  (warden recommendations)
       │     └─ complaint_limit_reviews        (warden / admin review per period)
       ├─ maintenance_staff   (1:1, role = 'staff')   ── complaint_categories, hostels, blocks
       ├─ auth_sessions       (refresh-token sessions)
       ├─ password_reset_tokens
       ├─ login_attempts      (every sign-in attempt, success or failure)
       └─ notifications ── notification_deliveries (email / sms / whatsapp, future)

hostels ── blocks ── floors ── rooms ─┬─ room_qr_codes      (one live code per room)
                                      ├─ room_assignments   (student ↔ room history)
                                      └─ complaints

departments ── complaint_categories ── predefined_problems ── complaints ─┬─ complaint_assignments   (staff, history)
state_classifications (Food: TN, AP, KL…) ───────────────────────────────┤
                                                          ├─ complaint_reopens       (append-only reopen cycles)
                                                          ├─ complaint_status_history (append-only)
                                                          ├─ complaint_remarks
                                                          ├─ complaint_images
                                                          └─ feedback (1 per complaint)

monthly_reports ─┬─ report_deliveries (one row per report × batch × recipient)
                 └─ report_downloads
report_recipients · hostel_qr_codes

admin_audit_logs (append-only) · system_settings · ticket_counters · otp_verifications · schema_migrations
```

## Tables

| Group | Table | Purpose |
|---|---|---|
| Identity | `users` | One row per person: role, name, email (stored lowercase), mobile, bcrypt hash, active flag, lockout counters, forced-password-change flag |
| | `admins` | Admin code (`ADM-01`) and designation |
| | `management_staff` | Warden / estate manager / supervisor: employee code (used to sign in), designation |
| | `management_hostel_scopes`, `management_department_scopes` | What each manager may see. Wardens without a hostel see nothing; estate managers without scopes see everything; supervisors see complaints routed to them |
| | `login_attempts` | Identifier, success, reason (`bad_password`, `locked`, `inactive`, `unknown_identifier`), IP and user agent. Never the password |
| | `students` | Register number, department, year, roster link, verification method/time; course, admission year, expected/actual graduation, `academic_status`, `account_status`, deactivation and complaint-restriction details |
| | `student_account_history` | Append-only: every deactivation, reactivation, status or academic change, recommendation and restriction (with batch id for bulk actions) |
| | `student_deactivation_requests` | Warden recommendations; one pending request per student |
| | `maintenance_staff` | Staff ID, maintenance category, `department_id`, `specialization`, assigned hostel/block, availability |
| | `auth_sessions` | Refresh-token sessions (SHA-256 hashes only), rotation and revocation |
| | `password_reset_tokens` | Hashed, single-use, expiring reset tokens |
| | `student_registry` | The college roster used to verify students at registration |
| | `otp_verifications` | Keyed-hash one-time codes with attempt and resend limits; `context` holds the verified room, roster record and contact details |
| Structure | `hostels`, `blocks`, `floors`, `rooms` | Hostel hierarchy; room numbers are unique per block |
| | `room_assignments` | Which student is in which room, and when (`vacated_at IS NULL` = current) |
| | `room_qr_codes` | Opaque random token per room; regenerating revokes the old one; scan counters |
| Catalogue | `departments` | Electrical, Plumbing, Civil, Housekeeping, IT, Food, Laundry, Security, General; `default_supervisor_id` receives new complaints |
| | `complaint_categories`, `predefined_problems` | Admin-managed, ordered, activatable; `is_other` marks free-text problems; `department_id` routes complaints; `requires_state_classification` (Food) |
| | `state_classifications` | Food state / menu sections (TN, AP, KL), admin-managed |
| Complaints | `complaints` | Token, student, room, category/problem (+ snapshots), description, priority, status, due date; department, supervisor, state classification (+ name snapshot), escalation level, `resolved_at`, `verified_at`, `closed_at`, reopen count, `last_activity_at`, resolution notes |
| | `ticket_counters` | Per-year counter behind the token `HHD-YYYY-NNNNNN` (older tickets keep `HMD-YYYY-NNNNN`) |
| | `complaint_reopens` | One row per reopen: number, reason, who, previous status/resolution/staff. Reopen photos link here. Append-only |
| | `complaint_assignments` | Assignment history; one open assignment per complaint; accept/start/complete timestamps |
| | `complaint_status_history` | Every status transition and event (`event`, `metadata`) with actor and note; drives the timeline and the monthly report. Append-only |
| | `complaint_remarks` | Admin/staff/student remarks with visibility (`all`, `staff_admin`, `admin_only`) |
| | `complaint_images` | Metadata for complaint, completion and reopen photos (files stored privately on disk) |
| | `complaint_limit_reviews` | A warden's / admin's review of a student's complaint count for a period |
| | `feedback` | Rating 1–5 and comments, one per complaint |
| Messaging | `notifications`, `notification_deliveries` | In-app notifications and the email outbox (status, attempts, last error); `dedupe_key` guarantees an event notifies a user at most once |
| Reports | `monthly_reports` | Stored report data (JSON) per period; trigger `scheduled` or `manual`; a partial unique index allows one scheduled report per period |
| | `report_recipients` | Extra management email recipients (admins always receive reports) |
| | `report_deliveries` | Email deliveries per report, batch and recipient (unique), with attempts and errors |
| | `report_downloads` | Who downloaded which report in which format |
| Admin | `admin_audit_logs` | Who did what, to which record, with before/after JSON. UPDATE and DELETE are blocked by a trigger |
| | `system_settings` | Key/JSON settings (e.g. SLA hours per priority) |

## Integrity rules enforced by the database

- **Role pinning.** `admins`, `students` and `maintenance_staff` reference `users(id, role)` with the role fixed by a CHECK, so a student row can never point at an admin user.
- **Consistent hierarchy.** `rooms (floor_id, block_id)` references `floors (id, block_id)`, so a room can't sit on a floor from another block. Staff `(block_id, hostel_id)` must match an existing block in that hostel.
- **Problem belongs to category.** `complaints (problem_id, category_id)` references `predefined_problems (id, category_id)`.
- **One-at-a-time rules** (partial unique indexes):
  - one open room assignment per student
  - one open staff assignment per complaint
  - one non-revoked QR code per room
- **Soft delete.** Master data (`users`, `hostels`, `blocks`, `floors`, `rooms`, categories, problems, complaints, remarks, images) uses `deleted_at`. Uniqueness indexes ignore soft-deleted rows.
- **Domains** for roles, statuses, priorities, location codes, mobile numbers and lowercase emails keep the allowed values in one place.
- **`updated_at`** is maintained by a trigger on every table that has it.
- **Audit logs are append-only** (`prevent_modification` trigger). So are `complaint_status_history`, `complaint_reopens` and `student_account_history`.
- **No duplicate reports or emails.** `monthly_reports_scheduled_key` (one scheduled report per period), `report_deliveries (report_id, batch, recipient_email)` and `notifications (user_id, dedupe_key)` are unique; the job runner also takes a Postgres advisory lock.

## Indexes worth knowing

- Complaints by student (`student_id, created_at DESC`), status, priority, room, category, problem, creation date.
- Open complaints by `due_at` (partial index for the overdue scan).
- Assignments by staff (open, and full history).
- Notifications per user (recent first), plus unread per user.
- Audit logs by date, admin, entity and action.
- Complaints by department, supervisor, state classification, last activity and resolution date (migration 004).

## Backups and rollback

Take a backup before applying migrations to any database that holds real data:

```bash
cd server
npm run db:backup                     # writes server/backups/<db>-<timestamp>.dump (git-ignored)
PG_DUMP=/Library/PostgreSQL/18/bin/pg_dump npm run db:backup   # if the default pg_dump is older than the server
npm run db:migrate
```

Credentials are passed to `pg_dump` through environment variables, never on the command line or in the output.

Migrations are forward-only; there are no down scripts. To roll back, restore the backup into a fresh database and point `DATABASE_URL` at it:

```bash
createdb hostel_desk_restored
pg_restore --no-owner --dbname=hostel_desk_restored server/backups/<file>.dump
```

Migration 004 is additive. An application version from before the upgrade can still read the data, except for complaints in the new `verified` and `closed` statuses and the new roles.
