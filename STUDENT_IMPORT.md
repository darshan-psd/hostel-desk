# Student bulk import

Admins can add many students at once from an Excel (`.xlsx`, `.xls`) or CSV file. Nothing is written to the roster until the admin has reviewed the mapping and the preview and confirmed the import.

Related documents:

- [FIELD_MAPPING.md](FIELD_MAPPING.md): how spreadsheet columns are matched to fields.
- [VALIDATION_RULES.md](VALIDATION_RULES.md): every check and issue code.
- [STUDENTS_API.md](STUDENTS_API.md): the HTTP endpoints.

## What an import creates

An import adds **roster entries** (rows in `student_registry`, with `source = 'excel'`). It does not create accounts.

- No password is created, and no welcome email, OTP or invitation is sent.
- Imported email addresses and phone numbers are **not** marked verified.
- Each student activates their account through the existing **QR registration**: scan the hostel QR code and verify their email with a one-time code against the roster entry.
- A roster entry with a room **reserves a bed** while the student is unregistered.
  - Reserved beds count against room capacity everywhere: imports, manual add, QR room choices and admin room assignment.
  - QR registration places the student only in the reserved room. A different room returns `409 ROOM_NOT_ALLOCATED`.
- The optional **Mentor** column assigns the mentor for outpasses. School, HOD, dean and warden columns are only checked against the existing assignments (see [FIELD_MAPPING.md](FIELD_MAPPING.md#value-resolution-after-mapping)).
- Hostels, blocks, floors and rooms are **never created** by an import. Rows that refer to unknown or inactive locations are errors.

## The wizard (Admin → Students → Bulk import)

| Step | What happens |
| --- | --- |
| 1. Upload | Choose or drag a file. Limits come from settings (default 5 MB and 5,000 rows; hard caps are 20 MB and 10,000 rows). Blank and "with examples" templates can be downloaded here. |
| 2. Sheet | "Students" is used if the workbook has that sheet; otherwise the first visible sheet with data. The header row is detected automatically, and both can be changed. |
| 3. Column mapping | Columns are matched by canonical name, label or known alias (`mapped`). Similar names are only `suggested` and need **Accept**. Duplicate headers, and two columns mapped to one field, are conflicts. Required fields must be mapped before validation. You also choose the duplicate mode here. |
| 4. Validation | Every row is normalised and validated on the server. Summary cards show ready, warning, invalid, duplicate, conflict and existing rows, plus missing-required, room and department problems. |
| 5. Preview & corrections | Filter rows by status, or search them. Open a row to see the original cell, the normalised value and its issues. You can correct a value, exclude the row, undo corrections, or approve sensitive changes in update mode. The original value is always kept beside the correction. |
| 6. Confirm | Choose **All or nothing** (default) or **Import valid rows only**, tick the review box, and confirm. |
| 7. Importing | The request returns `202`, the import runs in the background, and the page polls its status. |
| 8. Result | Shows counts for added, updated, duplicates, skipped and failed. You can download the error report and the summary CSV, retry failed rows, or roll the import back. |

Import history (Admin → Students → More → Import history) lists every session with its uploader, confirmer, counts and outcome.

## Duplicate modes

| Mode | Existing student (same register number) |
| --- | --- |
| `skip` (default) | The row is marked `existing` and left unchanged. |
| `update` | Changed values become a proposed update (`update`). Name, email, room and mentor changes need per-row approval. Empty cells never clear existing values. Registered accounts are updated too, with an audit entry per student. |
| `strict_new` | The row is a conflict, which blocks an all-or-nothing import. |

An email that already belongs to a *different* student is always a conflict (`identity_conflict` or `email_in_use`). Identity values are never changed silently.

## Import modes

- **All or nothing (`strict`)** is the default. The confirm request is refused (`ROWS_INVALID`) while any included row is invalid, duplicated or in conflict. During the import, any row that fails re-validation inside the transaction rolls the whole import back.
- **Valid rows only (`valid_only`)** must be chosen explicitly. Problem rows are not imported; they are recorded as `skipped` or `failed` with a reason and appear in the error report.

## Safety and integrity

- **Deterministic and local.** Mapping uses no external or AI services; student data never leaves the server.
- **File checks.**
  - The file type is detected from its content, not its extension.
  - Macro-enabled files (`vbaProject.bin`, `.xls` VBA), password-protected files and zip bombs (over 200 MB uncompressed) are refused.
  - Formulas are flagged as errors and never evaluated.
  - CSV files are decoded as UTF-8 (a BOM is stripped) and cells are kept as text, so leading zeros survive.
- **Idempotency.** The confirm request carries an idempotency key. Confirming twice does not import twice, and re-importing the same file creates no duplicates: rows already on the roster become `existing`.
- **Concurrency.**
  - Every room the import touches is locked in id order.
  - Rows are re-validated inside the transaction.
  - Inserts use `ON CONFLICT DO NOTHING`, in batches of 500 (`jsonb_to_recordset`).
- **Background processing and recovery.**
  - The `studentImports` scheduler job recovers imports whose lock is older than 15 minutes and gives up after 3 attempts.
  - It expires unconfirmed sessions after `sessionHours` (default 24).
  - It deletes stored files and row data after `retentionDays` (default 90).
- **Rollback is compensating, not destructive.**
  - Roster entries added by the import that have **not** registered are deactivated (`is_active = false`) and their reserved beds released. Nothing is deleted.
  - Students who already registered are kept.
  - Updates made to existing students are **not** reverted; the result says how many.
- **Audit.** Uploading, confirming, completing, cancelling, retrying, rolling back, updating each student, and exporting are all written to the admin audit log.
- **Access.** Every import endpoint is admin only and rate limited: 40 requests per 15 minutes for upload, confirm and export.

## Settings

`GET` and `PUT /api/admin/student-imports/settings` read and change the `students.import` setting:

| Key | Default | Meaning |
| --- | --- | --- |
| `maxFileMb` | 5 | Upload size limit (at most 20). |
| `maxRows` | 5000 | Data-row limit (at most 10,000). |
| `sessionHours` | 24 | How long an unconfirmed session lasts. |
| `retentionDays` | 90 | How long files and row data are kept after the import finishes. |
| `rollNumberIsRegisterNumber` | `true` | Treat "Roll No" columns as the register number. |
| `requireRoom` | `false` | Make the room columns required. |
| `graduationMonthDay` | `05-31` | Date used when only a graduation year is given. |
| `hostelAliases` | `{}` | Extra spellings for hostel codes, e.g. `{ "Aravali": "ABH" }`. |

## Performance

The test suite imports 5,000 rows end to end (validate and import) in about 1 second against local PostgreSQL. Files up to 10,000 rows are supported.

## Known limitations

- The template has reference sheets (hostels, blocks, rooms with free beds, departments, years) instead of Excel drop-down validation, which SheetJS Community Edition cannot write.
- Roster entries have no academic status until the student registers.
- Hostel aliases are configured only through settings; there is no editor screen for them yet.
- Rollback does not revert updates to existing students.
- Background processing runs in the API process (a single instance). The scheduler resumes imports interrupted by a restart.
