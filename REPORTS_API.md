# Reports & Analytics API

Base path: `/api/reports`. All endpoints require a signed-in user (Bearer access token) and return the standard envelope `{ success, data, message?, meta? }`. Validation errors return **422** with `error.details.fields`.

## Who can call what

| Endpoint group | admin | warden | estate_manager | supervisor | staff | student |
|---|---|---|---|---|---|---|
| Analytics (`/dashboard`, `/complaints`, `/hostels`, `/maintenance`, `/feedback`) | all data | own hostels/blocks | own departments/hostels | complaints they supervise | 403 | 403 |
| `/staff` | all | scoped | scoped | scoped | **own row only** | 403 |
| `/options` | all | scoped | scoped | scoped | categories and themselves only | 403 |
| `/generate`, `/history`, `/:id`, `/:id/download` | all reports | own reports only | own reports only | own reports only | 403 | 403 |
| `/:id/send`, `/:id/retry`, `DELETE /:id`, `/schedules*`, `/delivery-logs`, `/email/test`, `/settings` | ✓ | 403 | 403 | 403 | 403 | 403 |

How the roles map to the brief: **Super Admin = `admin`** (Hostel Coordinator), **Admin = `estate_manager`**, **Hostel Warden = `warden`**, **Maintenance Staff = `staff`** (`supervisor` is the team lead). A report outside the caller's scope returns **404**, never 403, so report ids can't be probed. Scope is enforced in SQL on the server (`modules/access/scope.js` + `analytics.filters.js`).

## Global filters (query string on every analytics GET)

| Param | Values |
|---|---|
| `preset` | `today`, `yesterday`, `this_week`, `last_week`, `this_month`, `last_month`, `last_30_days` (default), `last_90_days`, `this_year`, `last_year`, `custom` |
| `from`, `to` | `YYYY-MM-DD`, required when `preset=custom` (at most 3 years) |
| `hostelId`, `blockId`, `floorId`, `roomId`, `categoryId`, `staffId` | ids |
| `priority`, `status` | comma-separated lists |

Periods are calendar dates in `APP_TIMEZONE` (Asia/Kolkata): `[from 00:00, to+1 00:00)`. Weeks start on Monday. The **previous period** is the same number of days immediately before (a full calendar month compares with the previous calendar month).

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/options` | Hostels, blocks, floors, categories and staff in scope |
| GET | `/options/rooms?floorId=` | Rooms of a floor |
| GET | `/dashboard?…&fresh=1` | 15 KPIs (value, previous, change %), trend, status/priority distributions, hostel and category comparisons, day×hour heatmap, staff top 10, rating distribution. Cached 60 s per scope and filter set; `fresh=1` bypasses the cache |
| GET | `/complaints?…&search&sort&order&page&pageSize&overdue&escalated` | Paged complaint report plus a period summary. `sort`: `created`, `ticket`, `priority`, `status`, `hostel`, `category`, `resolution`, `response` |
| GET | `/complaints/export?…` | The same as CSV (max 5000 rows, UTF-8 BOM) |
| GET | `/hostels?…&level=hostel\|block\|floor\|room` | Performance per location, residents, complaints per 100 residents, most common issue, attention flags |
| GET | `/maintenance?…` | Per category, recurring issues, top locations, open high-priority issues, 12-month trend |
| GET | `/staff?…` | Per-staff and team performance |
| GET | `/feedback?…` | Rating summary, distribution, per hostel/staff/category, latest 25 comments (no student identity) |
| POST | `/generate` | `{ reportType, filters, options?, recipients? }` → `201 { id, status: 'queued' }`. Generation runs in the background; poll `GET /:id`. Only admins can attach `recipients` |
| GET | `/history?status&reportType&method&page` | Generated reports with a delivery summary |
| GET | `/:id` | One report, with delivery logs (admin) |
| GET | `/:id/download` | Streams the stored PDF (audited) |
| POST | `/:id/send` | `{ recipients: { to, cc, bcc } }` → opens a new delivery batch |
| POST | `/:id/retry` | Regenerates a report whose generation failed, or re-queues its failed deliveries |
| DELETE | `/:id` | Deletes the report and its PDF (not while generating or sending); the audit trail is kept |
| GET | `/delivery-logs?reportId&status&page` | Email delivery log |
| GET / POST | `/schedules` | List / create schedules |
| PATCH / DELETE | `/schedules/:id` | Update / soft-delete a schedule |
| POST | `/schedules/:id/run` | "Send report now" for the latest completed period |
| GET | `/schedules/:id/preview[?download=1]` | Render the schedule's PDF without storing or emailing it |
| POST | `/email/test` | `{ to, scheduleId? }`: template + live summary, no attachment |
| GET / PUT | `/settings` | Retention, attention thresholds, recurring criteria, retry limits; plus the authorised recipient list |

`reportType` is one of `dashboard`, `complaints`, `hostels`, `maintenance`, `staff`, `feedback`, `management`. Static paths are registered before `/:id`. `/generate`, `/complaints/export`, `/send`, `/run`, `/preview` and `/email/test` share a rate limit of 30 requests per 15 minutes.

## Formulas

**Populations.** These are never mixed in one ratio.
- **Cohort:** complaints *created* in the period that match the filters, with their **current** status. All status KPIs, distributions, the resolution rate, SLA and satisfaction use the cohort.
- **Resolved in period:** `resolved_at` falls in the period. Used only by the "resolved" trend lines and by the feedback response rate.
- **Staff:** assignments *made* in the period.
- **Feedback:** feedback *submitted* in the period.

| Metric | Formula |
|---|---|
| New | cohort with status `submitted` |
| Pending | `submitted`, `reviewed`, `reopened` |
| Assigned | `assigned`, `accepted` |
| In progress | `in_progress`, `completed`, `admin_review` |
| Resolved | `resolved`, `verified`, `closed` |
| Overdue | open and `due_at < now()` |
| Critical | priority `emergency` |
| Resolution rate | resolved ÷ (cohort − rejected − cancelled) × 100 |
| Avg response time | mean(first management action − created). The first action is the first status-history row after submission by a non-student, non-system actor |
| Avg resolution time | mean(`resolved_at` − created), over resolved complaints that have a `resolved_at` |
| SLA compliance | resolved with `resolved_at ≤ due_at` ÷ resolved with both timestamps × 100 |
| Satisfaction | mean feedback rating (1–5) |
| Staff completion rate | completed ÷ (assigned − re-assigned away without completion) × 100 |
| Staff SLA | completed with `completed_at ≤ due_at` ÷ completed with `due_at` |
| Feedback response rate | resolved-in-period complaints with feedback ÷ resolved-in-period complaints |
| % change | (current − previous) ÷ \|previous\| × 100; **null** when previous is 0 or missing (the UI shows "change n/a") |
| Recurring issue | the same category reported ≥ `recurring.minCount` (default 2) times at one room (or block) within the period |
| Needs attention (hostel) | resolution rate < 60 %, or overdue ≥ 5, or avg resolution > 72 h, or satisfaction < 3 (all configurable) |

**Edge cases.** Division by zero returns `null` (shown as "—"). Missing timestamps are excluded from averages, never counted as zero. Soft-deleted complaints are excluded. A reopened complaint keeps one row, so it is never double-counted. Unassigned complaints count in the cohort, but not in staff figures. Empty periods return zeros or empty lists.
