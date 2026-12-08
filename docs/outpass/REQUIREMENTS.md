# DSU GatePass: requirements

From the brief "MASTER PROMPT — DSU GATEPASS WITH DEAN APPROVAL PORTAL". Verification status is in [CHECKLIST.md](CHECKLIST.md).

## The rule everything follows
**Student → Mentor → HOD → Dean → warden informed → student generates the outpass.**
- The Dean gives the final approval. No stage can be skipped, also not by an administrator.
- The warden is informed and can acknowledge. That is never an approval and never blocks the student.
- Every rejection needs a reason and ends the application.
- The student never chooses the approvers.
- The backend decides everything; the screens only show it.

## Roles
| Role | Can |
|---|---|
| Student | Apply, save drafts, track, cancel while undecided, generate, download and print |
| Mentor, HOD, Dean | Decide the applications assigned to them once the earlier stages are approved; see their students, history and reports. The Dean also sees departments and analytics |
| Warden | See and download approved outpasses of their hostels; mark notifications read or acknowledged; hostel reports |
| Administrator ("Super Admin" in the brief) | Accounts, schools, assignments, policy, types, reassignment, revocation, reports, schedules and audit. **Cannot approve or reject** |

## How approvers are found
| Approver | Rule |
|---|---|
| Mentor | The student's own mentor, else the mentor of department + year + section, else of department + year |
| HOD | The HOD of the student's department |
| Dean | The dean of the department's school, else the university-wide dean |
| Warden | Wardens of the student's block or hostel |

If any of them is missing or inactive, submission is refused with the reason, and the administrators are notified.

## Excluded on purpose
Overdue students and overdue detection, extension requests and approval, gate verification, entry and exit logs, a security staff portal, a QR gate scanner, location or movement tracking, "currently outside" figures, and a warden approval queue.
