# Modules

A map of the application's modules. Details: [MEMORY.md](MEMORY.md) (conventions), [docs/API.md](docs/API.md), [docs/DATABASE.md](docs/DATABASE.md). Paths per area are indicative; route prefixes are in docs/API.md.

| Area | Server (`server/src/modules/`) | Client (`client/src/features/`) |
|---|---|---|
| Authentication, sessions, account | `auth/`, `users/` | `auth/`, `account/` |
| QR registration | `registration/`, `qr-codes/` | `registration/` |
| Students and lifecycle | `students/` (directory, add/edit, exports) | `student/`, `admin/` (`StudentsPage`, `StudentDetailPage`, `RosterStudentPage`) |
| **Student bulk import** | `student-import/` (`/api/admin/student-imports`) | `admin/pages/StudentImport*Page.jsx`, `admin/students/` |
| Academic departments | `students/students.directory.service.js` (`/api/admin/academic-departments`) | `admin/components/AcademicDepartmentsDialog.jsx` |
| Complaints and workflow | `complaints/`, `categories/`, `departments/`, `feedback/`, `files/` | `student/`, `staff/`, `admin/` |
| Maintenance staff | `staff/` | `staff/` |
| Management roles and scope | `management/`, `access/` | `manage/`, `admin/` (shared console via `useConsole()`) |
| Hostels and rooms | `hostels/`, `rooms/` | `admin/` |
| Administration and settings | `admins/`, `settings/`, `audit/`, `admin-insights/`, `dashboard/` | `admin/` |
| Notifications and email | `notifications/`, `email-deliveries/`; transport in `server/src/integrations/email/` | `notifications/` |
| Reports (original) | `reports/`, `monthly-reports/` | `admin/` |
| **Reports & Analytics** | `analytics/` (`/api/reports`) | `reports/` |
| **DSU GatePass (outpasses)** | `outpass/` (`/api/outpasses`, `/api/mentor`, `/api/hod`, `/api/dean`, `/api/warden`, `/api/admin/outpass…`) | `outpass/`; docs in [docs/outpass/](docs/outpass/) |
| Background jobs | `server/src/jobs/` | — |

## Reports & Analytics

Sidebar section "Reports & Analytics" for admin, warden, estate manager and supervisor; maintenance staff get "My Performance".

| Page | Path (under the portal, e.g. `/admin`) | Who |
|---|---|---|
| Analytics Dashboard | `analytics` | console roles |
| Complaint Reports | `analytics/complaints` | console roles |
| Hostel Performance | `analytics/hostels` | console roles |
| Maintenance Reports | `analytics/maintenance` | console roles |
| Staff Performance | `analytics/staff` | console roles; staff ("My Performance") |
| Student Feedback | `analytics/feedback` | console roles |
| Student Analytics | `analytics/students` | admin, warden (scoped) |
| Report History | `analytics/history` | console roles (non-admins see their own reports) |
| Email Report Settings | `analytics/email-settings` | admin |

Server files: `analytics.filters.js` (filters, periods, scope SQL), `analytics.service.js` (KPIs and reports), `analytics.pdf.js` (PDF), `analytics.jobs.js` (queue, schedules, email), `analytics.reports.service.js` (history, schedules, settings), `analytics.routes.js`. Client: `features/reports/` (pages, `components/charts.jsx`, `ReportUI.jsx`, `ReportFilterBar.jsx`, `useReportFilters.js`, `reportUtils.js`) and `api/reports.api.js`.

## Student management

| Page | Path (under `/admin`) | Who |
|---|---|---|
| Students | `students` | admin; warden at `/warden/students` (scoped, read-only roster rows) |
| Student detail | `students/:id` | admin, warden |
| Roster entry (awaiting registration) | `students/roster/:id` | admin |
| Bulk import wizard | `students/import`, `students/imports/:id` | admin |
| Import history | `students/imports` | admin |

Workflow and rules: [STUDENT_IMPORT.md](STUDENT_IMPORT.md) · [FIELD_MAPPING.md](FIELD_MAPPING.md) · [VALIDATION_RULES.md](VALIDATION_RULES.md) · [STUDENTS_API.md](STUDENTS_API.md).
