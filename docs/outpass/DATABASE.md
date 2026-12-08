# DSU GatePass: database

Migration `server/src/db/migrations/008_outpass_gatepass.sql`. It only adds: no existing row is deleted or rewritten. It is applied to the development database, so **a further change needs a new migration (009)**.

## Changes to existing tables
| Table | Change |
|---|---|
| `user_role`, `actor_role` (domains), `management_staff` | Allow `mentor`, `hod`, `dean` |
| `academic_departments` | `school_id` |
| `students`, `student_registry` | `section` |

## New tables
| Table | Holds |
|---|---|
| `schools` | Schools / faculties |
| `mentor_assignments` | Mentor of one student, or of a class (department + year, optionally section) |
| `hod_assignments` | HOD of a department |
| `dean_assignments` | Dean of a school; `school_id` NULL = university-wide |
| `outpass_types` | The seven categories, with optional own limits |
| `outpass_policies` | Policy versions; one is current |
| `outpass_counters` | The yearly number behind `DSU-OP-YYYY-NNNNNN` |
| `outpass_requests` | The application, the assigned people, and a `snapshot` of names and places at submission |
| `outpass_approvals` | One row per stage (1 Mentor, 2 HOD, 3 Dean) |
| `outpass_documents` | The generated PDF: reference, storage key, version, SHA-256 |
| `outpass_attachments` | Supporting files |
| `outpass_notifications` | Links a notification to its outpass, and holds the acknowledgement |
| `outpass_audit_logs` | Every action; append-only |
| `outpass_report_schedules`, `outpass_report_deliveries` | Scheduled report emails |

The view `student_outpass_authorities` finds each student's mentor, HOD, dean and warden.

## Differences from the brief's table list
- **`warden_assignments`** is the existing `management_hostel_scopes`. A second table could contradict it.
- **`outpass_notifications`** has no message, channel, delivery status or retry count. Those are in `notifications` and `notification_deliveries`, which the existing email worker uses.

## Rules the database enforces
- Only the status changes in the brief are possible, and each forward step needs the earlier approvals (trigger `guard_outpass_request`).
- A submitted application's student, number, type, reason, destination and dates cannot be edited.
- A decided approval cannot be changed, and no approval can be deleted (trigger `guard_outpass_approval`).
- `outpass_approvals` accepts only the three level/role pairs. A warden level is impossible.
- A rejection needs a reason of at least five characters.
- An assignment must point to an account with the matching role. Each target has one open assignment; assignments are ended, not deleted.
- One report email per schedule, period and recipient.

Times are `TIMESTAMPTZ`, shown in Asia/Kolkata.

## Rollback
`008_outpass_gatepass.down.sql` is run by hand; the migrator ignores it. **It deletes every outpass, approval, assignment and outpass audit record, so back up first.** Deactivate the faculty accounts before running it, and remove the stored files under `<UPLOAD_DIR>/outpass-*` separately. Going up, down and up again was tested on the test database only.
