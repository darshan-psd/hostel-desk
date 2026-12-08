# DSU GatePass: API

Envelope, sign-in and status codes are as in [docs/API.md](../API.md). Lists return 20 rows per page. A record outside the caller's visibility answers **404**.

## Student: `/api/outpasses`
| Method | Path | |
|---|---|---|
| GET | `/options` | Own details, the four authorities, types, policy and what is missing |
| GET | `/dashboard`, `/my` | |
| POST | `/` | Multipart. `submit=true` submits; otherwise saves a draft |
| PATCH, DELETE | `/:id` | Drafts only |
| PATCH | `/:id/cancel` | While undecided |
| POST | `/:id/generate` | Creates the PDF, or returns the existing one |

These four also serve the other outpass roles, by visibility:
| Method | Path | |
|---|---|---|
| GET | `/:id`, `/:id/timeline` | |
| GET | `/:id/download` | Student, warden, admin. Expired or revoked: a watermarked copy |
| GET | `/:id/attachments/:attachmentId` | Not for wardens |

## Every portal: `/api/mentor`, `/api/hod`, `/api/dean`, `/api/warden`, `/api/admin`
| Method | Path | |
|---|---|---|
| GET | `/outpasses`, `/outpasses/:id` | Filters below |
| GET | `/outpasses/students`, `/outpasses/filters`, `/outpasses/analytics` | |
| GET | `/outpasses/reports` | The report types this role may use |
| GET | `/outpasses/reports/:type` | Preview; `format=pdf`, `xlsx` or `csv` downloads it |

The dashboard is `/dashboard`, and `/outpasses/dashboard` for the admin.

## Approvers: `/api/mentor`, `/api/hod`, `/api/dean`
| Method | Path | |
|---|---|---|
| GET | `/outpasses/pending`, `/approved`, `/rejected` | |
| PATCH | `/outpasses/:id/approve` | `{ remarks? }` |
| PATCH | `/outpasses/:id/reject` | `{ remarks }`, required |
| GET | `/departments`, `/analytics` | Dean only |

## Warden: `/api/warden`
There is no approve or reject endpoint.
| Method | Path |
|---|---|
| GET | `/outpasses/approved`, `/notifications` |
| PATCH | `/notifications/:id/read`, `/notifications/:id/acknowledge` |

## Admin: `/api/admin`
| Method | Path | |
|---|---|---|
| POST | `/outpasses/:id/reassign` | `{ role, facultyId, reason }`. Moves an undecided stage to another person; never decides it |
| PATCH | `/outpasses/:id/revoke` | `{ reason }`. Approved outpasses only |
| GET | `/outpasses/audit-logs` | |
| GET, POST, PATCH, DELETE | `/outpasses/report-schedules[/:id]` | |
| POST | `/outpasses/report-deliveries/:id/retry` | |
| GET | `/outpass-faculty` | People for the assignment forms |
| GET, POST, PATCH, DELETE | `/schools[/:id]` | |
| GET, POST, PATCH, DELETE | `/mentor-assignments[/:id]`, `/hod-assignments[/:id]`, `/dean-assignments[/:id]` | DELETE ends the assignment |
| GET, POST, PATCH | `/outpass-types[/:id]` | Switched off, not deleted |
| GET, PATCH | `/outpass-policy` | Each change is a new version |

Faculty accounts use the existing `/api/admin/users`.

## List filters
`view`, `status`, `typeId`, `departmentId`, `schoolId`, `hostelId`, `roomId`, `room`, `studentId`, `mentorId`, `hodId`, `deanId`, `wardenId`, `academicYear`, `section`, `documentStatus`, `wardenStatus`, `from`, `to`, `approvedFrom`, `approvedTo`, `search`, `page`, `pageSize`.

## Error codes
| Code | Meaning |
|---|---|
| `OUTPASS_ASSIGNMENT_MISSING` | No (active) mentor, HOD, dean, warden, room or department; `details.problems` lists them |
| `OUTPASS_OVERLAP`, `TOO_MANY_PENDING` | Clashes with another application; too many undecided ones |
| `STUDENT_NOT_ELIGIBLE` | The account is not active |
| `INVALID_TRANSITION` | Not this stage's turn, or already decided |
| `ASSIGNMENT_ENDED` | The approver lost the assignment; an administrator must reassign |
| `PERIOD_PASSED` | The return time has passed; the application can only be rejected |
| `OUTPASS_NOT_APPROVED`, `OUTPASS_EXPIRED` | The PDF cannot be generated |
| `DOCUMENT_NOT_GENERATED`, `DOCUMENT_MISSING`, `DOCUMENT_DAMAGED`, `DOCUMENT_FAILED` | Document problems |
| `REPORT_NOT_ALLOWED`, `ACTION_NOT_ALLOWED` | Not for this role |

## Differences from the brief
| Brief | Here |
|---|---|
| `GET /api/dean/reports`, `/api/warden/reports` | `/api/dean/outpasses/reports`, `/api/warden/outpasses/reports`: the same path in every portal |
