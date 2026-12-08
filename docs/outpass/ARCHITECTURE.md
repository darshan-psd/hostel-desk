# DSU GatePass: architecture

## Workflow
```
DRAFT ─submit→ PENDING_MENTOR ─→ PENDING_HOD ─→ PENDING_DEAN ─→ APPROVED ─→ EXPIRED (return time passed)
                    │                 │               │             └────→ REVOKED (admin, with a reason)
                    ├─ REJECTED_BY_MENTOR / _HOD / _DEAN
                    └─ CANCELLED (student, any pending state)
```
Dean approval, the student and warden notifications, the email queue rows and the audit entries are one transaction. Emails are sent afterwards by the existing worker, so a mail failure cannot undo an approval.

## Decisions
1. **One server module**, `server/src/modules/outpass/`. Mentor, HOD and Dean routers come from one factory, so the three portals cannot drift apart.
2. **One approval function** (`outpass.approvals.js` → `decide`). It locks the request row, then checks the approver, the stage and the earlier approvals. Database triggers refuse a skipped stage, an edit to a submitted application and a change to a decided approval, even if the code is wrong.
3. **One resolver**: the view `student_outpass_authorities` finds each student's mentor, HOD, dean and warden. Submission, faculty student lists and approval checks all use it.
   - Mentor: the student's own assignment, else class (department + year + section), else department + year.
   - HOD: the department. Dean: the school's dean, else the university-wide dean.
   - Warden: block-level scope first, then hostel-level.
4. **Snapshots.** Names and places are copied onto the request at submission; later changes never rewrite history.
5. **The warden is never an approver.** There is no warden stage, status or approve route. Every active warden of the student's hostel or block is notified.
6. **Changing a submitted application** means cancelling it and applying again (the new one links to the old one), which keeps the earlier approval history.
7. **Visibility** (`outpass.access.js`) is one SQL condition per role, used by lists, details, dashboards, analytics and exports. Anything outside it answers 404.
8. **Notification state is not duplicated.** Read state stays in `notifications` and email state in `notification_deliveries`.
9. **Documents.** The PDF is stored with its hash. Asking again returns the same file. Expired and revoked outpasses download as a watermarked "not valid" copy.

## Out of scope on purpose
Gate verification, QR scanning, entry/exit logs, overdue or extension handling, live location, "currently outside" figures and any warden approval.
