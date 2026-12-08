# DSU GatePass: repository audit

_2026-12-08, before any implementation._

## What exists
| Area | Finding | Use for GatePass |
|---|---|---|
| Stack | React 19 + Vite + Tailwind 4 client; Express 5 (ESM), Zod 4, plain SQL through `pg`; PostgreSQL 18 | As is |
| Sign-in | JWT access token + rotating httpOnly refresh cookie; the session is checked in the database on every request | As is. New roles sign in with the same form |
| Roles | `admin`, `warden`, `estate_manager`, `supervisor`, `staff`, `student` (PostgreSQL domain `user_role`) | Add `mentor`, `hod`, `dean`. "Super Admin" is the existing `admin` |
| Accounts | `management_staff` holds employee IDs; Admin → Management Users creates accounts | Extended to the three faculty roles |
| Students | `students` (accounts) and `student_registry` (college roster). Accounts are created only by QR registration | Add `section` |
| Academic departments | `academic_departments` (the `departments` table is **maintenance** departments) | Add `school_id` |
| Hostel and room | hostel → block → floor → room; `room_assignments` | Source of hostel and room on an outpass |
| Wardens | `management_hostel_scopes` (hostel or block) | This **is** the warden assignment table; no second one is created |
| Excel import | Sessions, header aliases, suggestions that need confirmation, preview, row errors, one transaction, error report | Extended with six columns |
| Notifications | `notifications` + `notification_deliveries` (transactional email outbox with retries and dedupe keys) | Reused. `outpass_notifications` adds the outpass link and the acknowledgement |
| Reports | pdfkit, SheetJS, CSV with formula protection, advisory-locked scheduler | Reused. Outpass schedules need `daily` and other report types, so they have their own table |
| Audit | `admin_audit_logs` (management actions only, append-only) | `outpass_audit_logs` also covers student actions |
| Files | Private local storage with a small interface | Reused for attachments and PDFs |

## Existing outpass functionality
None: no tables, routes, pages or roles. There is no earlier Warden approval flow, so **nothing has to be migrated** and no historical approvals exist.

## Missing relationships
- No school or faculty entity, and no department → school link.
- No mentor, HOD or dean accounts or mappings.
- No section on students.
- A student's department is stored as text. It matches `academic_departments.name` (the import and the forms enforce this).

## Risks noted
- The development database had not applied `007_staff_departments.sql`.
- The development server sends **real email** (`EMAIL_TRANSPORT=smtp`). Tests and browser checks must use the `_test` database with the console transport.
- `MANAGEMENT_ROLES` and `CONSOLE_ROLES` open the complaint console, so faculty roles must not be added to them.
- pdfkit's standard fonts cannot print non-Latin scripts.

## Baseline before the change
205 server tests and 31 client tests passing; lint clean.
