# Database reference

PostgreSQL 13+. The schema is defined by the numbered files in [`server/src/db/migrations/`](../server/src/db/migrations/). Change it only by adding a new numbered migration, never by editing an applied one; the migration runner warns if an applied file's checksum changes.

| Migration | Adds |
|---|---|
| `001_initial_schema.sql` | Every table, constraint, index and trigger below |
| `002_registration_otp_context.sql` | `otp_verifications.context` (the server-verified registration details each code was issued for), `resend_count`, `last_sent_at` |

## Entity overview

```
users ─┬─ admins              (1:1, role = 'admin')
       ├─ students            (1:1, role = 'student') ── student_registry (college roster)
       ├─ maintenance_staff   (1:1, role = 'staff')   ── complaint_categories, hostels, blocks
       ├─ auth_sessions       (refresh-token sessions)
       ├─ password_reset_tokens
       └─ notifications ── notification_deliveries (email / sms / whatsapp, future)

hostels ── blocks ── floors ── rooms ─┬─ room_qr_codes      (one live code per room)
                                      ├─ room_assignments   (student ↔ room history)
                                      └─ complaints

complaint_categories ── predefined_problems ── complaints ─┬─ complaint_assignments   (staff, history)
                                                          ├─ complaint_status_history
                                                          ├─ complaint_remarks
                                                          ├─ complaint_images
                                                          └─ feedback (1 per complaint)

admin_audit_logs (append-only) · system_settings · ticket_counters · otp_verifications · schema_migrations
```

## Tables

| Group | Table | Purpose |
|---|---|---|
| Identity | `users` | One row per person: role, name, email (stored lowercase), mobile, bcrypt hash, active flag, lockout counters, forced-password-change flag |
| | `admins` | Admin code (`ADM-01`) and designation |
| | `students` | Register number, department, year, roster link, verification method/time |
| | `maintenance_staff` | Staff ID, maintenance category, department, assigned hostel/block, availability |
| | `auth_sessions` | Refresh-token sessions (SHA-256 hashes only), rotation and revocation |
| | `password_reset_tokens` | Hashed, single-use, expiring reset tokens |
| | `student_registry` | The college roster used to verify students at registration |
| | `otp_verifications` | Keyed-hash one-time codes with attempt and resend limits; `context` holds the verified room, roster record and contact details |
| Structure | `hostels`, `blocks`, `floors`, `rooms` | Hostel hierarchy; room numbers are unique per block |
| | `room_assignments` | Which student is in which room, and when (`vacated_at IS NULL` = current) |
| | `room_qr_codes` | Opaque random token per room; regenerating revokes the old one; scan counters |
| Catalogue | `complaint_categories`, `predefined_problems` | Admin-managed, ordered, activatable; `is_other` marks free-text problems |
| Complaints | `complaints` | Ticket ID, student, room, category/problem (+ snapshots), description, priority, status, due date, resolution time |
| | `ticket_counters` | Per-year counter behind `HMD-YYYY-NNNNN` |
| | `complaint_assignments` | Assignment history; one open assignment per complaint; accept/start/complete timestamps |
| | `complaint_status_history` | Every status transition with actor and note (drives the timeline) |
| | `complaint_remarks` | Admin/staff/student remarks with visibility (`all`, `staff_admin`, `admin_only`) |
| | `complaint_images` | Metadata for complaint and completion photos (files stored privately on disk) |
| | `feedback` | Rating 1–5 and comments, one per complaint |
| Messaging | `notifications`, `notification_deliveries` | In-app notifications; deliveries table is ready for email/SMS/WhatsApp |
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
- **Audit logs are append-only** (`prevent_modification` trigger).

## Indexes worth knowing

- Complaints by student (`student_id, created_at DESC`), status, priority, room, category, problem, creation date.
- Open complaints by `due_at` (partial index for the overdue scan).
- Assignments by staff (open, and full history).
- Notifications per user (recent first), plus unread per user.
- Audit logs by date, admin, entity and action.
