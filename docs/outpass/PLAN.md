# DSU GatePass: plan

The brief has 20 phases. They were built in five steps, each tested before the next.

| Step | Brief phases | Result |
|---|---|---|
| 1. Audit | 1 | [AUDIT.md](AUDIT.md), [ARCHITECTURE.md](ARCHITECTURE.md) |
| 2. Database and roles | 2, 3, 5 | Migration 008, three new roles, the approver lookup |
| 3. Backend | 4, 6, 12, 14, 15, 16, 18 | `server/src/modules/outpass/`, the import columns, jobs |
| 4. Frontend | 7–11, 13, 17 | `client/src/features/outpass/`, sidebars, admin pages |
| 5. Verification and documents | 19, 20 | Tests, browser walkthrough, these files |

## What has to happen before students can use it
1. Create the mentor, HOD and dean accounts (Admin → Faculty Management).
2. Add the schools and link the departments, unless one dean covers the whole university.
3. Assign mentors, HODs and deans (Admin → Faculty Assignments), and give every hostel a warden.
4. Open the list of students with missing approvers (`/admin/outpass-students`, linked from the Outpass Dashboard). It must be empty.
5. Review the policy and the outpass types.
6. Run one real application from start to finish, with real email.
7. Add recipients to the report schedules and switch them on, if wanted.

The items that are still open are under "Pending Verification" in [CHECKLIST.md](CHECKLIST.md).
