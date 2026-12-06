# Reports & Analytics: setup and operations

## Install / upgrade

The module adds no new npm packages: it uses `pdfkit`, `nodemailer` and `pg` on the server and `recharts` in the client, all of which were already installed.

```bash
cd server
PG_DUMP=/path/to/pg_dump-matching-server npm run db:backup   # always back up first
npm run db:migrate                                            # applies 005_reports_analytics.sql
cd .. && npm run build                                        # client
```

Migration 005 only adds tables (`report_schedules`, `generated_reports`, `report_delivery_logs`, `report_audit_logs`) and two indexes. It changes no existing table, and it inserts three **disabled** default schedules.

**Rollback** (manual; the migrator ignores this file): `psql "$DATABASE_URL" -f server/src/db/migrations/005_reports_analytics.down.sql`, then remove `server/storage/uploads/reports/`.

## Environment variables

No new variables. The module uses:

| Variable | Use |
|---|---|
| `APP_TIMEZONE` (default `Asia/Kolkata`) | Report periods and default schedule timezone |
| `JOBS_ENABLED`, `JOBS_INTERVAL_MINUTES` (default 5) | The scheduler that runs schedules, the PDF queue, deliveries and retention |
| `EMAIL_TRANSPORT`, `EMAIL_FROM`, `SMTP_*` | The existing email service. Credentials never reach the browser |
| `UPLOAD_DIR` | Private storage; PDFs are stored under `reports/YYYY/MM/<uuid>.pdf` |

## Scheduling

- The schedules live in `report_schedules`: weekly (default Monday 08:00), monthly (1st, 08:00) and yearly (1 January, 08:00), in Asia/Kolkata. **All start disabled.** An admin must add at least one primary recipient and enable them under *Reports & Analytics → Email Report Settings*.
- Each run reports on the **previous completed** period: the Monday–Sunday week, calendar month or calendar year.
- The pipeline is: scheduler tick (`jobs/scheduler.js`, advisory-locked so only one instance runs it) → `runDueSchedules` → `generated_reports` row (`queued`) → `processReportQueue` (aggregates, PDF, private storage) → `report_delivery_logs` → `processDeliveryQueue` → `purgeExpiredReports`.
- **No duplicates.** A unique index on (schedule, report type, period, scope) makes a second enqueue a no-op.
- **Restart and missed-run recovery.** The schedule's `next_run_at` is persisted. After downtime, up to three missed occurrences are enqueued, each for the period it was due for. A generation stuck in `generating` for longer than `jobTimeoutMinutes` (default 10) is reclaimed.
- **Retries.** Generation and each delivery retry with exponential backoff (2, 4, 8… minutes, capped at 4 h), up to `maxAttempts` (default 5). Admins can retry manually from Report History.
- **Cron instead of the in-process timer.** Set `JOBS_ENABLED=false` and run `npm run jobs:run` from cron.

## PDF generation

`server/src/modules/analytics/analytics.pdf.js` renders PDFs on the server with pdfkit. No browser is involved, so scheduled reports work headless. The layout is A4 with a cover, executive summary with KPIs and previous-period comparison, vector charts, hostel, maintenance and staff sections, feedback, detailed records with repeated table headers, data-driven observations and recommendations, headers and footers, and "Page X of Y". The logo is read from `client/public/dsu-logo.png` when present. File names follow `DSU_Weekly_Report_YYYY-MM-DD_to_YYYY-MM-DD.pdf`, `DSU_Monthly_Report_<Month>_<YYYY>.pdf` and `DSU_Yearly_Report_<YYYY>.pdf`.

## Email

- **Recipients** must be active management users (admin, warden, estate manager, supervisor) or active entries in the existing approved recipient list (*Admin → Monthly Reports → Recipients*). Any other address is rejected with a 422. Recipients who lose access are dropped from scheduled runs, and this is audited.
- **One message per recipient.** Each recipient receives their own message, so CC/BCC addresses are never exposed to others. The type is recorded per log row.
- **"Accepted"** means the SMTP server accepted the message; it does not confirm inbox delivery. Placeholder domains (`@example.com`) are logged as **skipped**.
- **Template.** Subject: `DSU Hostel Help Desk | <Weekly/Monthly/Yearly> Management Report | <period>`. The body is responsive HTML with a plain-text fallback. Admins can override the subject (`{report}`, `{period}`) and the opening paragraph per schedule.
- **Testing.** Tests force `EMAIL_TRANSPORT=console`, so nothing is sent. Use *Send Test Email* or `npm run email:test -- you@address` with a real address.

## Settings (`system_settings` key `reports.analytics`)

`retentionDays` (365), `attention.{minResolutionRate 60, maxOverdue 5, maxAvgResolutionHours 72, minSatisfaction 3}`, `recurring.{minCount 2, level room}`, `jobTimeoutMinutes` (10), `maxAttempts` (5). Edit them under *Email Report Settings → Report rules*.

## Production checklist

1. Back up the database, then run the migration.
2. Check SMTP with `npm run email:test -- you@university.edu`.
3. Make sure exactly one instance runs jobs, or rely on the advisory lock. Use `JOBS_ENABLED=false` elsewhere.
4. Make sure the storage volume behind `UPLOAD_DIR` is persistent and backed up.
5. Add the recipients, enable the schedules, and use *Preview report* and *Send test email* once.
