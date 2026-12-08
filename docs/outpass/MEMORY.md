# DSU GatePass: project memory

Read this and [PROGRESS.md](PROGRESS.md) before working on GatePass. General conventions are in the root [MEMORY.md](../../MEMORY.md); the reasons behind the design are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Where things are
- **Server:** `server/src/modules/outpass/`. `.approvals` decides, `.access` controls visibility, `.student.service` applies, `.document` makes the PDF, `.insights` counts, `.reports` exports and schedules.
- **Client:** `client/src/features/outpass/`, routes in `routes/outpassRoutes.jsx`, calls in `api/outpass.api.js`.
- **Tests:** `server/tests/outpass.test.js`, `client/tests/outpass.test.jsx`.

## Don't break these
- **Never add a warden approval**, in code, in the database or as a status.
- **Never let an administrator approve.** They reassign or revoke.
- Every query about outpasses starts from `baseQuery(viewer, add)`. Filtering afterwards leaks records into totals.
- A dashboard figure opens a list with the same condition (`viewSql`, `figureLink`).
- Approval, notifications, email queue rows and audit entries share one transaction. Pass `db` down.
- Show `snapshot` names for a submitted application, not the current ones.
- Do not add `mentor`, `hod` or `dean` to `MANAGEMENT_ROLES` or `CONSOLE_ROLES`: those open the complaint console.
- Migration 008 is applied. Change the schema with 009.

## Easy to get wrong
- `departments` are **maintenance** departments. Academic ones are `academic_departments`.
- A student's department is text and must equal an academic department's name; otherwise no HOD is found.
- The form sends local time without a zone (`YYYY-MM-DDTHH:mm`), read as Asia/Kolkata.
- The warden sees the timeline without remarks. `getOutpass` removes them in **two** places, `approvals` and `timeline`.
- `outpassApiFor(role)` must return the same object each time. A new object per render makes `useAsync` reload forever.
- Shared constants belong in `outpassMeta.js`, not in component files (ESLint `react-refresh`).
- The existing warden pages are the complaint console (`/warden`). GatePass adds `/warden/outpass` beside them.

## Testing by hand
The development server sends **real email**. Use a `_test` database with the console transport instead. `npm run db:seed:demo` adds `MEN-CSE`, `MEN-IT`, `HOD-CSE`, `HOD-IT` and `DEAN-SET` with the demo password; never run it on production.
