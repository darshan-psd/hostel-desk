# Test reports

## Dynamic outpass workflow (2026-12-09)

Environment: local macOS, PostgreSQL 18 `hostel_desk_test`, console email transport (no real email sent).

| Suite | Result |
|---|---|
| Server `npm test` | **254 / 254 passed** |
| Client `vitest run` | **61 / 61 passed** |
| Client ESLint (`src`, `tests`) | clean |
| Client `vite build` | succeeded |
| Dev DB: backup (`backups/hostel_desk-2026-12-09T09-42-42-194Z.dump`), `db:migrate` 010, boot + `/api/health` | passed |

New `server/tests/outpass-workflow.test.js` (11 tests) covers: weekday / Sunday / special working day / holiday-range day types and precedence; routing kept after a later calendar change; routing by departure date and draft re-routing at submit; full working-day chain with no Dean skip; AD rejection; holiday chain with Dean `SKIPPED_BY_POLICY`, never notified or able to act; holiday submit without a Dean assignment; emergency priority, queue order, server-derived priority, mandatory reason/remarks, parallel authorized approvers, bypass record (who/when/why), non-authorized and warden-early attempts (409), rejection, policy-configured approver roles, student emergency contacts; portal isolation and immutability. `server/tests/outpass.test.js` updated to the 5-stage chain.
Client: action label per role/next stage (incl. holiday AD → Warden, emergency "Authorize Emergency"), apply form route preview and emergency reason validation.

**Not verified:** manual browser click-through of every portal, responsive layouts, `npm audit`. Server ESLint is not configured for flat config (pre-existing).

## Warden approval stage (2026-12-09)

Environment: local macOS, PostgreSQL 18 `hostel_desk_test`, console email transport (no real email).

| Suite | Result |
|---|---|
| Server `npm test` (node:test + supertest) | **242 / 242 passed** |
| Client `vitest run` | **56 / 56 passed** |
| Client ESLint | clean |
| Client production build (`vite build`) | succeeded |
| API boot against dev DB (`/api/health`, unauthenticated warden route → 401) | passed |

New/changed scenarios in `server/tests/outpass.test.js`: full Mentor→HOD→Dean→Warden run with every notification counted; rejection at each of the 4 stages; double-click approval (409); warden cannot skip the Dean; other-hostel warden cannot view/approve/reject (404); generate/download before final approval (409); inactive warden reported to admin and reassigned; legacy 3-approval outpass still generates; dashboard figures equal their lists; failed email does not undo approval. A test-helper bug meant `wardenAbh` calls hit a non-existent route (false 404 pass); fixed.

Not executed: browser click-through, responsive/visual checks, session-expiry and network-failure E2E in a real browser, dependency audit.

## Student management & bulk Excel import (2026-12-06)

Environment: local macOS, Node `node:test` + supertest, PostgreSQL 18 `_test` database. No email was sent: imports never send email, and the test transport is forced.

| Check | Result |
|---|---|
| New suite `server/tests/student-import.test.js` | **38 / 38 passing** |
| Full server suite (`cd server && npm test`) | **178 / 178 passing**, no regressions (QR registration, reports and lifecycle suites unchanged) |
| Client lint (`npx eslint src --max-warnings=0`) | clean |
| Client build (`npm run build`) | succeeds |

The suite covers:

- the mapping engine and normalisation;
- file intake and RBAC, and the template;
- preview with no writes, strict import with idempotency, and re-import with no duplicates;
- duplicates, conflicts and valid-only mode; relationships and room capacity;
- corrections and exclusion; update mode with approval; strict_new;
- strict rollback on a concurrent change, retry, restart recovery, cancel and expiry, and compensating rollback;
- CSV leading zeros and sheet choice; 5,000 rows (about 1.0 s);
- manual add and edit, the directory, summary and warden scope, and exports;
- QR registration only into the reserved room, and reserved beds counting against capacity;
- student analytics (real counts, scope, no personal data), the Student Summary PDF, and readable labels.

**Browser checks.** Headless Chrome, built client, `_test` database, 1440 px:

- Students page as admin (5,020 rows) and as warden (scoped to 5).
- Roster entry page.
- The import wizard's mapping step, using a messy CSV with alias, suggested and unmapped columns.
- The wizard's preview step (invalid and duplicate rows flagged) and result step (5,000 imported).
- Import history and Student Analytics.

Fixed during these checks:

- raw status and source keys shown in the analytics donuts;
- the preview's issues column was too narrow;
- cramped summary cards;
- small files shown as "0.00 MB";
- "E-mail ID" was only suggested;
- a dead "View" action on roster rows for wardens.

**Not tested in the browser:**

- Submitting the Add Student modal, and uploading from the UI (both covered by API tests).
- Phone-width layout of the new pages.
- Production-sized rosters above 5,000 rows.

---

## Reports & Analytics module

Date: 2026-12-06. Environment: local macOS, Node with `node:test` + supertest, PostgreSQL 18 `_test` database, `EMAIL_TRANSPORT` forced to the test transport (no real email sent).

### Results

| Check | Result |
|---|---|
| New suite `server/tests/reports-analytics.test.js` | **26 / 26 passing** |
| Full server suite (`cd server && npm test`) | **140 / 140 passing** (42 suites), no regressions |
| Client lint (`npm run lint`) | clean |
| Client build (`npm run build`) | succeeds |

### What the new suite covers

| Area | Tests |
|---|---|
| Calculations | KPIs from real records using the documented formulas; filters (category, priority, hostel); % change with zero or missing previous values; complaint report paging, sort and search; hostel → room drill-down; maintenance, staff and feedback reports |
| Access control | Students and anonymous users refused; staff see only their own row; wardens see only their hostels; admin-only endpoints refuse other roles; another user's report returns 404 |
| PDF and history | Background generation of a management PDF recorded in history; every report type renders, including an empty period; file naming |
| Email | Unauthorised recipients rejected, authorised ones emailed once; failures back off, end as failed and retry safely; subject and body format |
| Reliability | Recovery of a generation that crashed mid-way; append-only report audit log; retention purge removes expired files |
| Schedules | Three default schedules exist and are disabled; cannot enable without recipients; next run computed; no duplicate period; catch-up after downtime |
| Calendar (Asia/Kolkata) | Previous Monday–Sunday week; previous month and year, including leap years; configured local run time; presets across year boundaries |

### Browser checks

Headless Chrome against the built client and the `_test` database:
- All 8 pages as **admin**, the 7 console pages as **warden**, and "My Performance" as **staff**, at 1366 px. No error states or failed API calls.
- The dashboard at **390 px** (phone). Chart cards overflowed at first; this was fixed with `min-w-0` and re-checked.
- Fixed during the checks: heatmap column collapse, donut legend wrapping, missing switch labels, a "0/0 accepted" history label, and staff names wrapping.

### Not tested

- Real SMTP delivery of a generated report. Schedules are disabled and no recipients are configured. Run *Send test email* after configuring.
- Performance with production-sized data. The development database had no complaints.
- Cross-browser checks beyond Chrome.
- PDF export started from the browser UI. Generation and download are covered by API tests.
