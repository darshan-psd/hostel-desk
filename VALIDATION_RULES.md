# Validation rules (student import and manual entry)

Manual add and edit (`POST /api/admin/students`, `PATCH …/roster/:id`, `PATCH …/students/:id`) use the **same normalisers** as the import, so a value accepted in one place is accepted in the other.

## Issue format

Every issue on an import row carries:

- `field` and `code`;
- `severity`: `error`, `warning` or `info`;
- `message`, and an optional `suggestion`;
- `original` (the spreadsheet value) and `corrected` (true when an admin override is in use).

The error report CSV adds the row number, column header, original value and normalised value. Corrections are stored separately (`overrides`); the original cell is never altered.

## Cell inspection (every field)

| Code | Severity | Rule |
| --- | --- | --- |
| `formula` | error | The cell contains a formula. Formulas are never evaluated; enter the value instead. |
| `cell_error` | error | The cell holds an Excel error such as `#N/A` or `#REF!`. |
| `control_characters` | error | The value contains invisible control characters. |
| `placeholder` | info | Values like "NA", "nil", "none" or "-" are treated as empty. |

## Field normalisation

| Field | Normalisation | Error codes |
| --- | --- | --- |
| Full name | Trims and collapses spaces. Must be text containing letters (any script); digits and symbols such as `<>{}$%*_=` are rejected; 2–120 characters. A leading `=`, `+` or `@` is `suspicious_value`. | `invalid_type`, `invalid_format`, `invalid_length`, `suspicious_value` |
| Register number | Trimmed and upper-cased (changing the case is not treated as altering the value). A numeric cell gives `numeric_identifier` (warning). A number Excel has rounded (more than 15 digits, or scientific notation) is an error. | `precision_loss`, `invalid_format`, `invalid_length` |
| Email | Trimmed and lower-cased, then checked against a standard address pattern. | `invalid_format` |
| Phone / alternate phone | Spaces, brackets, dots and hyphens are removed. Indian mobiles (starting 6–9) become 10 digits, dropping a `+91`, `91` or `0` prefix. Other numbers written with `+` and 8–15 digits are kept as entered and give `international_phone` (info). A phone stored as a number too large to be exact is `precision_loss`. | `invalid_format`, `invalid_type`, `precision_loss` |
| Academic year | Accepts 1–6, "2nd", "II", "Second year" and similar. | `invalid_format` |
| Section | Upper-cased; a leading "Section" or "Sec" is removed. Up to 10 letters, digits or "-". | `invalid_format` |
| Admission date | Accepts Excel date cells, `YYYY-MM-DD`, `12 Jun 2025` / `12-June-2025`, `June 12, 2025`, and `dd/mm/yyyy` when it cannot be misread (day above 12, or day equal to month). `05/06/2025` is an error, never a guess. A date stored as a plain number is also ambiguous. | `invalid_date`, `ambiguous_date` |
| Expected graduation | Same as a date. A bare year becomes `year` + `graduationMonthDay` (default `05-31`) and gives `year_only` (info). | `invalid_date`, `ambiguous_date` |
| Department, course, batch, hostel, block | Text is trimmed and collapsed. | `invalid_length` |
| Floor, room, bed | Trimmed; floor accepts "Ground", "G" and numbers. | `invalid_format` |
| Any | A value of the wrong type for the field, or an implausible one. | `invalid_type`, `suspicious_value` |

## Row rules

| Code | Severity | Rule |
| --- | --- | --- |
| `required` | error | A required field is empty: full name, register number, email, phone, department or academic year (and the room columns when `requireRoom` is on). |
| `sample_row` | error | The row is a template example ("Sample Student …" with an `@example.com` email). |
| `unknown_department`, `ambiguous_department`, `inactive_department` | error | The department could not be resolved to exactly one active academic department. |
| `department_mapped` | info | A code or alias was resolved, e.g. "CSE" → "Computer Science and Engineering". |
| `unknown_hostel`, `inactive_hostel` | error | The hostel does not exist or is inactive. |
| `unknown_block`, `inactive_block`, `block_required` | error | The block does not exist, is inactive, or is needed to identify the room. |
| `unknown_room`, `inactive_room`, `floor_mismatch` | error | The room does not exist, is inactive, or is on a different floor from the one given. |
| `incomplete_location` | error | A room was given without its hostel, or a hostel without its room. |
| `room_matched_loosely` | warning | The room number matched one room only after ignoring formatting differences; the message names the room used. |
| `room_full` | error | No free bed. Capacity minus occupants minus reservations, counted in file order, so earlier rows take beds first. |
| `no_room` | warning (error when `requireRoom` is on) | No room given; the student chooses one at QR registration. |
| `duplicate_in_file`, `duplicate_email_in_file` | error | The same register number or email appears on more than one row. Every copy after the first is a duplicate. |
| `already_exists` | error | `strict_new` mode only: the register number is already on the roster or registered. |
| `identity_conflict` | error | The row's register number already exists, but its email belongs to a different student or user. |
| `email_in_use` | error | A new student's email already belongs to another student or to a staff/management account. |
| `approval_required` | warning | Update mode: a name, email, room or mentor change waits for approval. |
| `unknown_faculty`, `ambiguous_faculty`, `inactive_faculty` | error | The mentor, HOD, dean or warden could not be resolved to exactly one active account with that role. |
| `unknown_school`, `school_mismatch` | error | The school does not exist, or the department does not belong to it. |
| `authority_mismatch` | error | The HOD, dean or warden in the row is not the one assigned to that department, school or hostel. |
| `warden_not_checked` | warning | A warden was given without a room, so it could not be checked. |

## Row status

| Status | Meaning | Imported? |
| --- | --- | --- |
| `ready` | Valid, no warnings. | Yes |
| `warning` | Valid, with warnings or info. | Yes |
| `update` | Update mode: approved changes to an existing student. | Yes (as an update) |
| `existing` | Already on the roster or registered (skip mode), or nothing changed. | No (skipped) |
| `invalid` | At least one error. | No; blocks All-or-nothing |
| `duplicate` | Duplicate within the file. | No; blocks All-or-nothing |
| `conflict` | Identity conflict or existing student in `strict_new`. | No; blocks All-or-nothing |
| `excluded` | Excluded by the admin. | No |
| `imported`, `updated`, `skipped`, `failed` | Outcome after the import ran. | — |

Rows are re-validated inside the import transaction. A row that became invalid since the preview (for example, the room filled up or the email was taken meanwhile) fails the whole import in All-or-nothing mode, or is recorded as `failed` in Valid-rows-only mode.
