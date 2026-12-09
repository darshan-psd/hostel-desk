# DSU GatePass: project memory

Read this and [PROGRESS.md](PROGRESS.md) before working on GatePass. General conventions are in the root [MEMORY.md](../../MEMORY.md); the reasons behind the design are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Where things are
- **Server:** `server/src/modules/outpass/`. `.approvals` decides, `.access` controls visibility, `.student.service` applies, `.document` makes the PDF, `.insights` counts, `.reports` exports and schedules.
- **Client:** `client/src/features/outpass/`, routes in `routes/outpassRoutes.jsx`, calls in `api/outpass.api.js`.
- **Tests:** `server/tests/outpass.test.js`, `server/tests/outpass-workflow.test.js` (calendar/holiday/emergency), `client/tests/outpass.test.jsx`. Outpass.test disables calendar rules so random dates never hit a holiday.

## Don't break these
- **Approval levels are canonical (migration 010):** MENTOR 1, HOD 2, AD 3, DEAN 4, WARDEN 5 (`LEVELS`; `FACULTY_LEVELS` = first 4). Each request's own `outpass_approvals` rows are its route — pre-009 requests have 3 rows, 009-era 4 (no AD). Never assume a full chain; iterate the rows.
- **Routing lives in `outpass.workflow.js`.** Day type comes from `university_calendar` (date range > weekly > default working day). Holiday: Dean row `SKIPPED_BY_POLICY`. Emergency: authorized rows PENDING in parallel; first approval bypasses the rest (`BYPASSED_WITH_AUTHORIZATION`, `bypassed_by`, `bypass_reason`). Priority is server-derived.
- **Never let an administrator approve.** They reassign or revoke.
- Every query about outpasses starts from `baseQuery(viewer, add)`. Filtering afterwards leaks records into totals.
- A dashboard figure opens a list with the same condition (`viewSql`, `figureLink`).
- Approval, notifications, email queue rows and audit entries share one transaction. Pass `db` down.
- Show `snapshot` names for a submitted application, not the current ones.
- Do not add `mentor`, `hod` or `dean` to `MANAGEMENT_ROLES` or `CONSOLE_ROLES`: those open the complaint console.
- Migrations up to 010 are applied (dev DB backed up first). Change the schema with 011.

## Easy to get wrong
- `departments` are **maintenance** departments. Academic ones are `academic_departments`.
- A student's department is text and must equal an academic department's name; otherwise no HOD is found.
- The form sends local time without a zone (`YYYY-MM-DDTHH:mm`), read as Asia/Kolkata.
- The warden is an approver: they see remarks and attachments of applications that reached them, plus every finally approved outpass of their hostels (`baseQuery` LEFT JOINs `mine` for wardens).
- `outpassApiFor(role)` must return the same object each time. A new object per render makes `useAsync` reload forever.
- Shared constants belong in `outpassMeta.js`, not in component files (ESLint `react-refresh`).
- The existing warden pages are the complaint console (`/warden`). GatePass adds `/warden/outpass` beside them.

## Testing by hand
The development server sends **real email**. Use a `_test` database with the console transport instead. `npm run db:seed:demo` adds `MEN-CSE`, `MEN-IT`, `HOD-CSE`, `HOD-IT`, `AD-SET` and `DEAN-SET` with the demo password; never run it on production.
