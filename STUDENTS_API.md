# Students API

All endpoints are under `/api` and need a bearer access token. Responses use the standard envelope `{ success, data, meta?, message? }`. Errors use `{ success: false, error: { code, message, details: { fields } } }`.

The import endpoints are described with their workflow in [STUDENT_IMPORT.md](STUDENT_IMPORT.md).

## Directory

`GET /admin/students` (admin) and `GET /manage/students` (warden, scoped to their hostels and blocks) list students.

| Query | Values |
| --- | --- |
| `page`, `pageSize` | `pageSize` ≤ 100 |
| `search` | name, register number, email or mobile |
| `registration` | `registered` (default, for backward compatibility), `pending` (roster entries awaiting QR registration), `all` |
| `hostelId`, `blockId`, `floorId`, `roomId` | location filters |
| `roomStatus` | `assigned`, `unassigned` |
| `accountStatus` | `active`, `inactive`, `suspended`, `deactivated`, `awaiting_registration` |
| `academicStatus` | `active`, `graduated`, `discontinued`, `transferred`, `hostel_vacated` |
| `department`, `academicYear` (1–6), `batch` | academic filters |
| `source` | `qr`, `manual`, `excel`, `roster` |
| `restricted` | `true` for complaint-restricted students |
| `lifecycle` | `graduating` |
| `sort` | `name`, `register`, `department`, `year`, `hostel`, `room`, `created`, `lastLogin`, `complaints`, `graduation` |
| `order` | `asc`, `desc` |

Each item has these fields:

- `key` and `kind` (`account` or `roster`).
- `id`: the user id for an account, the registry id for a roster entry.
- `registryId`, `registered` and `source`.
- `fullName`, `registerNumber`, `email`, `mobile` and `alternateMobile`.
- `department`, `course`, `academicYear`, `batch`, `admissionDate` and `expectedGraduationDate`.
- `academicStatus`, `accountStatus` and `complaintRestricted`.
- `complaintCount`, `lastLoginAt`, `createdAt` and `bedNumber`.
- `room`: `{ id, roomNumber, floor, block, hostel }`, or `null`.

`GET /admin/students/summary` (admin) and `GET /manage/students/summary` (warden, scoped) return counts: `total`, `registered`, `active`, `inactive`, `awaiting`, `with_room`, `without_room`, `restricted`, `excel`, `qr` and `manual`.

## Adding and editing students (admin)

| Method and path | Purpose |
| --- | --- |
| `GET /admin/students/form-options` | Academic departments, and hostels → blocks → floors, for the dependent drop-downs. |
| `GET /admin/students/room-options?blockId=&floorId=` | Rooms with `capacity`, `occupied`, `reserved` and `free` beds. |
| `POST /admin/students` | Adds a roster entry (`source = manual`). The body is listed below the table. Returns `201`. No account, password, email or OTP is created. |
| `GET /admin/students/roster/:id` | A roster entry. If the student has since registered, it returns `{ registeredAs: userId }` instead. |
| `PATCH /admin/students/roster/:id` | Edits a roster entry, including its reserved room. |
| `POST /admin/students/roster/:id/status` | `{ active, reason }` deactivates or re-activates the entry. A reason is required to deactivate. The entry is never deleted. |
| `PATCH /admin/students/:id` | Edits a registered student. The register number cannot change. An email change requires `confirmEmailChange: true`. Use the existing transfer endpoint to change rooms. The linked roster entry is kept in sync. |
| `GET /admin/students/:id` | Student detail, now including `alternateMobile`, `batch`, `admissionDate`, `bedNumber`, `source`, `importSessionId` and `complaintStats { total, pending, resolved, reopened }`. |

The `POST /admin/students` body takes `fullName`, `registerNumber`, `email`, `mobile`, `alternateMobile`, `department`, `course`, `academicYear`, `batch`, `admissionDate`, `expectedGraduationDate`, `roomId`, `bedNumber` and `accountStatus`.

Values go through the same normalisers as the import (see [VALIDATION_RULES.md](VALIDATION_RULES.md)). Field errors come back as `422` with `details.fields` keyed by body field. Identity clashes are `409`. A full room is `409 ROOM_FULL`.

### Academic departments (admin)

| Method and path | Purpose |
| --- | --- |
| `GET /admin/academic-departments` | Lists departments: `{ id, name, code, aliases, isActive }`. |
| `POST /admin/academic-departments` | `{ name, code?, aliases?, isActive? }` |
| `PATCH /admin/academic-departments/:id` | A department used by students cannot be renamed. Aliases must not clash with another department. |

## Exports (admin)

`GET /admin/students/export` takes the directory filters plus `format` (`csv`, `xlsx` or `pdf`) and `report`. The optional `from` and `to` set the period for the registrations, imports and complaints reports.

| `report` | Contents |
| --- | --- |
| `students` | Complete student report (personal details) |
| `room_allocation` | Students with their rooms |
| `occupancy` | Beds, occupied, reserved and free, per room |
| `hostel_summary` | Counts per hostel |
| `department_summary` | Counts per department and year |
| `registrations` | Registrations in the period |
| `imports` | Bulk import sessions |
| `complaints` | Complaints per student |

Exports are audited (`students.exported`) and rate limited. Cell values that start with `=`, `+`, `-` or `@` are neutralised against formula injection.

## Bulk import (admin): `/admin/student-imports`

| Method and path | Purpose |
| --- | --- |
| `GET /template?samples=true\|false` | The `.xlsx` template, with Instructions and reference sheets. |
| `GET /fields` | Fields, with labels, the required flag and aliases. |
| `GET /settings`, `PUT /settings` | Import settings (see STUDENT_IMPORT.md). |
| `GET /` | Import sessions (history), filtered by `status`. |
| `POST /` | Multipart upload of a `file`. Creates a session with an automatic mapping. Returns `201`. |
| `GET /:id`, `GET /:id/status` | The session, or a lightweight status for polling. |
| `POST /:id/sheet` | `{ sheetName, headerRow? }` |
| `POST /:id/mapping` | `{ choices: [{ index, field \| null, ignore? }], duplicateMode? }`. Validates straight away when the mapping is complete. |
| `POST /:id/validate` | Re-validates. |
| `GET /:id/rows` | Rows, filtered by `status` (one status, a comma list, or the shortcuts `attention` and `errors`) and `search`. |
| `PATCH /:id/rows/:rowId` | `{ overrides?: { field: value }, excluded?, approve?: { full_name\|email\|room: bool } }`. Returns `{ session, row }`. |
| `POST /:id/rows/:rowId/reset` | Removes the row's corrections. |
| `POST /:id/confirm` | `{ importMode: 'strict' \| 'valid_only', idempotencyKey?, confirm: true }`. Returns `202`; processing runs in the background. |
| `POST /:id/cancel` | Cancels a session that has not been imported. |
| `POST /:id/retry` | Re-validates failed and skipped rows of a failed or partly completed import. |
| `POST /:id/rollback` | `{ reason, confirm: true }`. Deactivates the import's unregistered roster entries. |
| `GET /:id/errors` | Error report CSV: row, column, field, original, normalised, type, message and suggestion. |
| `GET /:id/summary.csv` | Per-row outcome CSV. |

Error codes include `UNSUPPORTED_FILE`, `TYPE_MISMATCH`, `CORRUPT_FILE`, `MACRO_FILE`, `PASSWORD_PROTECTED`, `FILE_TOO_LARGE`, `TOO_MANY_ROWS`, `EMPTY_SHEET`, `NO_DATA_ROWS`, `BAD_ENCODING`, `NOT_VALIDATED`, `ROWS_INVALID`, `NOTHING_TO_IMPORT`, `DUPLICATE_SUBMISSION`, `NOT_RETRYABLE`, `NOT_ROLLBACKABLE` and `ROW_IMPORTED`.

## Student analytics

`GET /reports/students` is available to console roles. The server applies scope, so a warden sees only their hostels. It takes the report filters: `preset`, `from`, `to`, `hostelId` and `blockId`.

It returns aggregates only, with no names or contact details:

- `period` and `previous`.
- `kpis`: 14 KPIs, each `{ key, label, value, previous?, change?, unit?, info? }`.
- `hostels`, `departments`, `years`, `accountStatus` and `sources`: each a list of `{ key, label, value, registered, awaiting }`.
- `occupancy`: a list of `{ code, name, beds, occupied, reserved, free, rate }`.
- `registrations`: `{ granularity, points: [{ bucket, registered, added }] }`.
- `complaints`: `{ granularity, points: [{ bucket, complaints, students }] }`.
- `imports`: the last 12 months, as `[{ month, sessions, imported, updated, failed }]`.

The `students` report type is also accepted by `POST /reports/generate` and by report schedules. It produces the "Student Summary Report" PDF (`DSU_Student_Summary_Report_<from>_to_<to>.pdf`).

## QR registration changes

- A roster entry with an allocated room can register **only into that room**. Any other room returns `409 ROOM_NOT_ALLOCATED`.
- Its reserved bed is excluded from the capacity check for that student only.
- Room choices offered by hostel QR codes count reserved beds as occupied.
