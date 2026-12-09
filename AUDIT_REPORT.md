# Full project audit (2026-12-07)

> **Dynamic workflow review (2026-12-09):** authorization for every new transition is enforced on the server (`assertCanDecide` + DB guard triggers): only the stage owner can act; holiday Deans never receive the request; emergency approval requires an authorized role from policy and remarks; the warden can't act before the route completes; admins still can't approve; request type/priority/route are immutable after submit. No new secrets; backups dir is git-ignored.

Covers the server, the client and all six portals (student, staff, admin, warden, estate manager, supervisor).

**Result:** the main workflows work from start to finish. The audit found 13 bugs: 4 high, 6 medium and 3 low.

**Update (same day): all 13 bugs are fixed and covered by regression tests** in `server/tests/audit-fixes.test.js` and `client/tests/`. The tables below describe the problems as they were found. The items under "Check before going live" and "Smaller improvements" are still open.

**Setup:** the existing client build, the `_test` database and headless Chrome. Email was captured in memory, so nothing was sent. The development database was not touched.

"Live" means the bug was reproduced in the running app. "Code" means it was found by reading the source and not reproduced.

## Warden approval stage (2026-12-09)

| # | Sev | Finding | Resolution |
|---|---|---|---|
| W1 | P1 | No Warden approval: Dean's approval was final, warden only informed | Migration 009 + level-4 stage in `outpass.constants/approvals/access/query/notify/document/routes` |
| W2 | P2 | PDF disclaimer hard-coded "Mentor, HOD and Dean" | Lists the actual approvers |
| W3 | P2 | Test helper sent `wardenAbh` requests to `/api/wardenAbh/…` (route 404), so the cross-hostel check passed for the wrong reason | Helper fixed; check now exercises the real route |
| W4 | P3 | Warden could not see supporting documents or approver remarks | Visible once the application reaches the warden (they now decide) |

## Bugs

### High

| # | Problem | Where | Suggested fix | Evidence |
|---|---|---|---|---|
| 1 | **Typing in a reason dialog can close it and lose the text.** Focus lands on the ✕ button instead of the text box, so the first space presses ✕. Focus also doesn't return to the button that opened the dialog. | [Modal.jsx:49](client/src/components/ui/Modal.jsx#L49) | Focus the autofocus field or the first form field. Remember the opening button before focus moves. | Live |
| 2 | **Photos can't be added after a rework.** The photo limit counts every photo ever added to the complaint. Staff who used all 5 can't add proof of the second repair. Students hit the same limit on a second reopen. | [complaintActions.service.js:475](server/src/modules/complaints/complaintActions.service.js#L475) | Count photos per work cycle. | Live |
| 3 | **Forwarding to a department with no supervisor leaves the old supervisor on the complaint.** They can't assign their own staff (422), and the complaint isn't counted as having no supervisor, so it can get stuck. | [complaintActions.service.js:87](server/src/modules/complaints/complaintActions.service.js#L87) | Clear the supervisor when the department changes and has no default. | Live |
| 4 | **An estate manager limited to certain departments sees "Complaint not found" after forwarding outside them**, although the forward was saved. | Same function | Return success without reloading the complaint, then go back to the list. | Live |

### Medium

| # | Problem | Where | Suggested fix | Evidence |
|---|---|---|---|---|
| 5 | **Deactivating a student doesn't free their bed.** The room showed 1/2 occupied before and after. | `server/src/modules/students/students.lifecycle.service.js` | End the room assignment on deactivation, or offer it as a choice in the dialog. | Live |
| 6 | **Staff "My Performance": the Category filter is always empty**, because staff get a 403 for the filter options. | [analytics.routes.js:53](server/src/modules/analytics/analytics.routes.js#L53) | Allow staff a limited set of options, or hide the filter. | Live |
| 7 | **Two counts don't match the lists they open.** The admin dashboard "Resolved" card showed 4 and opened 2. The Analytics "Reopened" card showed 2 and opened 1, in four portals. | [AdminDashboard.jsx:64](client/src/features/admin/pages/AdminDashboard.jsx#L64), [analytics.service.js:119](server/src/modules/analytics/analytics.service.js#L119) | Link to `group=resolved` and `reopened=true`. | Live |
| 8 | **The warden's "complaint limit exceeded" notification links to an admin page**, so it leads to "Access denied". | `complaintLimits.service.js` (module since removed) | Build the link from the recipient's role. | Wrong link live, redirect from code |
| 9 | **Security: spreadsheet formulas in CSV exports.** A student can enter `=HYPERLINK(...)` as a custom problem, and it reaches the admin's CSV as a formula. | [csv.js:9](client/src/utils/csv.js#L9) | Reuse the guard already in `server/src/utils/csv.js`. | Live |
| 10 | **Some invalid input returns a 500 error instead of 400.** This happens with very large IDs and with NUL characters. No data was exposed. | [errorHandler.js:10](server/src/middleware/errorHandler.js#L10) | Map Postgres codes `22003` and `22021` to 400. | Live |

### Low

| # | Problem | Where | Suggested fix | Evidence |
|---|---|---|---|---|
| 11 | **Date filters use the database's timezone.** On a UTC server, complaints made between midnight and 5:30 am IST fall on the wrong day. | [complaints.query.js:85](server/src/modules/complaints/complaints.query.js#L85), and similar filters in reports, audit log, feedback, login activity and email outbox | Set the session timezone once in `server/src/config/db.js`. | Code |
| 12 | **Enter or Space on a button inside a clickable table row can open the row instead.** Monthly Reports is affected; Students already guards against it. | [DataTable.jsx:52](client/src/components/ui/DataTable.jsx#L52) | Ignore key events that start inside a nested control. | Code |
| 13 | **One input on Admin → Settings has no label** for screen readers. | `/admin/settings` | Add a label. | Live |

### How the fixes behave

- **Photos (2):** the limit applies to each round of work (assignment or rework) and to each reopen. Earlier photos are kept.
- **Forwarding (3, 4):** the old supervisor stays only if they cover the new department. A manager who forwards a complaint out of their own departments returns to the list with a confirmation.
- **Beds (5):** deactivation ends the room assignment and keeps it in the room history. Reactivating a student doesn't restore the room. Suspending keeps the bed. A deactivated student can't be given a room and isn't listed under "Without room".
- **Beds of students deactivated before this fix** stay occupied until an admin vacates them.
- **Staff filter (6):** staff get the categories, but not the hostel layout or their colleagues.

## Check before going live

- **`hostel.sql` is committed to git.** It is a database dump with user, session, OTP and password-reset tables. Its rows were not inspected. If any are real, remove the file from git history and reset the affected passwords.
- **`.env.example` contains a personal ngrok URL, a LAN IP address and a username.** Replace them with placeholders.
- **Client packages have 2 known vulnerabilities:** `cross-spawn` (critical, Windows command injection) and `minimatch` (low). `npm audit fix` covers both. The root and server packages have none.
- **Rate limits are per IP address:** 10 failed logins per 15 minutes and 300 API calls per minute. Students sharing hostel Wi-Fi could lock each other out.

## Smaller improvements

- "Deactivate block" acts on one click, with no confirmation. So do the category and problem switches.
- Success messages cover the bottom-right button for a few seconds, for example "Save mapping and validate" in the student import.
- The complaints CSV export stops at 5,000 rows and shows no loading or error state (code).
- A brief network failure while the session is being refreshed signs the user out (code).

## What was tested and works

| Area | Result |
|---|---|
| Server tests | 178 of 178 passed |
| Client lint and build | Clean |
| Client API calls | 288 replayed: no missing routes, no 500s |
| Invalid-input test | 4,930 requests to 261 endpoints; the only 500s are bug 10 |
| Page loads | 236 across all roles, desktop and mobile: no crashes, broken images or sideways scrolling |
| Buttons and controls | More than 750 clicked: no JavaScript errors |
| Links, filters and menus | 258 links, 200 filters, 32 menu items and 74 count cards: no broken links |
| Complaint lifecycle | Every status, across all six roles |
| Registration | Hostel and room QR codes, email code, wrong code, invalid QR, already registered |
| Passwords and sessions | Wrong password, forgot and reset, reused reset link refused, change password, sign out |
| Photos | Student complaint and staff completion uploads; wrong file type refused |
| Admin forms | Hostel, block, floor, rooms, staff, warden, department, category, problem, student, report recipient |
| Student import | Upload, mapping, preview, import, rollback |
| Reports | PDF export in four portals, monthly report, CSV and Excel downloads, QR images |
| Background jobs | All 10 jobs and the email queue ran without errors |

## Not tested

- Real email delivery through SMTP.
- Browsers other than Chrome, and real phones.
- Many users at the same time.
- The production server configuration.

## Follow-up: how modules and roles connect (2026-12-08)

Checked navigation and routes, API permissions, dashboard and report links, notification links, and what happens in other modules when a user, department or block changes.

| Problem found | Now |
|---|---|
| **Staff added or edited in the app were never linked to a department.** Their supervisor couldn't see or assign them, and they were missing from team workload and department staff counts. | The staff form has a Department list, filled in from the category. Migration 007 links existing staff. |
| **Work under a deactivated supervisor could get stuck.** Only the deactivated supervisor was asked to verify completed work, and the complaint wasn't listed as having no supervisor. | Admins are asked instead, the complaint is listed under "No supervisor", and the deactivation dialog gives the number of open complaints. |
| **Deleting a department could widen someone's access.** An estate manager whose only department was deleted would see all departments. | Refused until they have another department. |
| **Staff notifications linked to complaints they could no longer open** (reassigned or cancelled). | No link, unless they completed work on it and can still open it. |
| **Dashboard figures opened lists with other totals:** "Raised today", "By priority", "Escalated" and "Without a supervisor". | Each opens exactly what it counts. |
| **Analytics links dropped the block, floor, room, priority, status and staff filters.** | All filters are carried over. |
| **The complaint list didn't show some filters it was opened with** (resolved group, several statuses, block). | Shown in the filter boxes. |
| **The staff specializations in Settings weren't used anywhere.** | Offered in the staff form. |
| Wrong or impossible instructions: the estate manager's verification notice, the warden's "Change room" item, the block deletion message. | Corrected or removed. |
| Registration offered years 1–5, the rest of the app 1–6. | 1–6 everywhere. |

**Removed:** the complaint-limit module (page, menu items, settings, dashboard card, report section, API) and the student complaint restrictions it controlled. A student restricted earlier can raise complaints again. Existing data stays in the database, unused.

Tests: `server/tests/module-wiring.test.js` and `client/tests/module-wiring.test.jsx`.
