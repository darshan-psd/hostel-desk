# DSU GatePass: checklist

`[x]` built and verified as stated. `[ ]` **Pending Verification**: built, but not verified as stated.
**T** = automated test. **B** = clicked through in headless Chrome on the production build, with a separate `_test` database and console email.

## Built, by phase of the brief
- [x] 1 Audit and documents
- [x] 2 Roles and access, enforced by the API (T, B)
- [x] 3 Approver lookup, missing-approver message and admin alert, snapshot, audited reassignment (T, B)
- [x] 4 Excel import: section, school, mentor, HOD, dean, warden (T)
- [x] 5 Database: migration and rollback on the test database; migration on the development database
- [x] 6 State machine, locking, database triggers (T)
- [x] 7 Student portal (T, B)
- [x] 8 Mentor portal (T, B)
- [x] 9 HOD portal (T, B)
- [x] 10 Dean portal, with departments and analytics (T, B)
- [x] 11 Warden portal, information only (T, B)
- [x] 12 PDF: one document per outpass, watermark once revoked or expired (T, B)
- [x] 13 Admin dashboard, charts and filters (T, B)
- [x] 14 Notifications and email queue (T with the test transport)
- [x] 15 Sixteen reports as PDF, Excel and CSV; schedules without duplicates (T; some exports also B)
- [x] 16 API
- [x] 17 Sidebars, tables, empty and error states; the pages checked at 390 px don't scroll sideways (B)
- [x] 18 Security and audit: see [SECURITY.md](SECURITY.md)
- [x] 19 Tests: the table below
- [x] 20 Documents

## Acceptance tests from the brief
| Test | Result |
|---|---|
| Student submits → Mentor; Mentor → HOD; HOD → Dean; Dean → approved | Pass (T, B) |
| Dean before HOD, HOD before Mentor: denied | Pass (T) |
| Mentor, HOD or Dean rejects: workflow stops | Pass (T) |
| Missing Dean assignment; invalid warden mapping: submission blocked | Pass (T) |
| Unauthorized Dean or Warden access: denied | Pass (T) |
| Warden attempts approval: denied | Pass (T) |
| Dean approval stores the student and warden notifications | Pass (T) |
| Warden has not acknowledged: generation allowed | Pass (T) |
| Email delivery fails: approval stays valid | Pass (T) |
| PDF before Dean approval denied; after it generated | Pass (T, B) |
| Second generation request: same document | Pass (T) |
| Concurrent approvals: one wins | Pass (T) |
| Invalid Excel mapping: validation error | Pass (T) |
| Scheduled report twice: one email | Pass (T) |
| Existing hostel modules: no regression | Pass: the existing suites pass, and every sidebar page of all nine roles loads (B) |

## Pending Verification
- [ ] Real SMTP delivery of outpass and report emails
- [ ] Printing on paper
- [ ] In the browser: creating and editing schedules, schools and outpass types; changing and ending an assignment; retrying a failed delivery. The API for schools, types, dean assignments and schedule delivery is tested
- [ ] Importing a file with the new columns through the browser wizard
- [ ] The complete workflow with the university's real accounts, assignments and students
- [ ] Production environment variables and HTTPS
- [ ] Restoring the backup, and the rollback script on a database with real data
- [ ] Many simultaneous users
- [ ] Keyboard-only use and a screen reader
- [ ] Browsers other than Chrome
