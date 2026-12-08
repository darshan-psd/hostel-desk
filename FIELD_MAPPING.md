# Field mapping (student import)

Column mapping is **deterministic and runs locally** on the server (`server/src/modules/student-import/import.mapping.js`). No external or AI service is involved. A column is only finalised automatically when its header is an exact, known name. Anything less certain is a suggestion that the admin must accept.

## Header normalisation

Before matching, each header is normalised:

1. Unicode NFKC, then lower case.
2. "E-mail" and "E mail" become "email".
3. `#` becomes "no".
4. Punctuation, `_` and `-` become spaces, and repeated spaces collapse.
5. Token synonyms are applied: `number`, `num`, `nbr`, `nos` and `#` become `no`; `mob` becomes `mobile`; `ph`, `tel` and `telephone` become `phone`.

So "Reg. Number", "REG_NO", "reg-no" and "Reg #" all normalise to `reg no`.

## Matching order

| Priority | Method | Result |
| --- | --- | --- |
| 1 | Canonical key (e.g. `register_number`) | `mapped` |
| 2 | Field label (e.g. "Register number") | `mapped` |
| 3 | Approved alias (table below) | `mapped` |
| 4 | Similarity (Dice coefficient ≥ 0.8) | `suggested`, with a confidence score; never final until accepted |
| 5 | Manual choice in the wizard | `mapped` (method `manual`) |

**Sample checks.** A column matched by name is downgraded to `suggested` when its sample values do not fit the field. Examples: an "Email" column where most values are not email addresses; a "Phone" column containing `@` values or mostly non-phone values.

**Conflicts.** These must be resolved before validation:

- Two columns with the same header. Ignoring all but one re-maps the survivor automatically.
- Two columns mapped to the same field. A lone survivor becomes `mapped` only if it was matched by name, label, alias or manual choice.

**Roll number.** "Roll No", "Roll Number", "RollNo", "Student Roll No" and "Roll" map to `register_number` while the setting `rollNumberIsRegisterNumber` is `true` (default). Otherwise they must be mapped manually.

## Fields and aliases

`*` marks a required field. `requireRoom: true` also makes the room columns required.

| Field | Label | Accepted headers (aliases) |
| --- | --- | --- |
| `full_name` * | Full name | student name, name, full name, student full name, name of the student, candidate name |
| `register_number` * | Register number | register number, register no, reg no, reg number, registration number, registration no, regd no (+ roll number aliases) |
| `email` * | Email | email, email id, email address, student email, mail id, mail, e mail, college email, student email id |
| `mobile` * | Phone number | phone, phone number, mobile, mobile number, contact no, contact number, student mobile, student phone |
| `alternate_mobile` | Alternate phone | alternate phone, alternate phone number, alternate mobile, alternate mobile number, alt phone, alt mobile, secondary phone, alternate contact |
| `department` * | Department | department, dept, branch, department name, dept name |
| `course` | Course | course, programme, program, degree, course name |
| `academic_year` * | Academic year | year, academic year, current year, year of study, study year |
| `section` | Section | section, sec, class section |
| `batch` | Batch | batch, academic batch, batch year |
| `hostel` | Hostel | hostel, hostel name, hostel code |
| `block` | Block | block, block name, block number, block code |
| `floor` | Floor | floor, floor number, floor no |
| `room_number` | Room number | room, room no, room number, room id |
| `bed_number` | Bed number | bed, bed no, bed number |
| `admission_date` | Admission date | admission date, date of admission, joining date, date of joining |
| `expected_graduation` | Expected graduation | graduation year, expected graduation, expected graduation date, passing year, year of passing, graduation date |
| `school` | School | school, school name, school code |
| `mentor` | Mentor | mentor, mentor name, mentor id, mentor email, mentor code, faculty mentor |
| `hod` | HOD | hod, hod name, hod id, hod email, head of department, head of the department |
| `dean` | Dean | dean, dean name, dean id, dean email |
| `warden` | Hostel warden | warden, warden name, warden id, warden email, hostel warden |

The list is also available at `GET /api/admin/student-imports/fields`. Columns that are not mapped are reported as warnings and are not imported.

## Value resolution after mapping

- **Department.** Matched against `academic_departments` by name, code or alias, ignoring case and punctuation. "CSE", "C.S.E." and "Computer Science and Engineering" all resolve when they are configured. An unknown value is an error; a value matching several departments is ambiguous; an inactive department is an error. Admins manage departments and aliases under Students → More → Academic departments.
- **Hostel.** Matched by code, name or a `hostelAliases` setting entry.
- **Block, floor and room.** Resolved within the hostel. A room number that matches exactly one room only after ignoring formatting differences is a `room_matched_loosely` warning naming the room used.
- **Mentor, HOD, dean, warden.** Matched by employee ID or email, else by the exact name. Similar names are never guessed. Only the mentor is written; the school, HOD, dean and warden columns are optional and only checked against the existing assignments.
- **No creation.** Locations and departments are never created by the import.
