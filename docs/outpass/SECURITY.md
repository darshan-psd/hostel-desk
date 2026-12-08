# DSU GatePass: security

"Tested" means an automated test in `server/tests/outpass.test.js` unless another place is named. "Existing" means the application already did this and the new routes use the same code.

| Area | How it works | Verified |
|---|---|---|
| Sign-in and sessions | Existing: short access token, rotating http-only `SameSite=Strict` refresh cookie, live session check on every request | Existing tests |
| Roles | Checked once per router (`routes/index.js`). Faculty roles have no access to the complaint console | Tested |
| Who sees which record | One SQL condition per role (`outpass.access.js`), used by lists, details, figures, charts and exports. Outside it: 404 | Tested |
| Who may decide | The assigned person, in the matching role, still holding the assignment, at the right stage | Tested |
| No skipped stage | Checked in code **and** by database triggers | Tested |
| Simultaneous decisions | The request row is locked; one decision wins, the others get 409 | Tested |
| Administrator | Can reassign or revoke, with a reason and an audit entry. There is no admin approve or reject route | Tested |
| Warden | No approve or reject route. Never receives approver remarks or supporting documents | Tested |
| Approvers sent by the student | Ignored; they are looked up on the server | Tested |
| Uploads | PDF, JPG, PNG and WebP by file content, not by name. Size and count limits. Private storage, sent as a download with `nosniff` | Content check: tested |
| Document | Only after all three approvals and within the validity period. SHA-256 checked at download. Ended outpasses carry a watermark | Tested, except a damaged file |
| SQL injection | Parameterised queries; ids and choices validated with Zod | By construction |
| XSS | React escapes output; existing Content-Security-Policy | By construction |
| CSRF | API calls need the bearer token; the cookie only renews it and is `SameSite=Strict` | Existing |
| Spreadsheet formulas | Neutralised in CSV and Excel exports | Tested |
| Rate limits | Saving applications: 40 per hour. Reports and generation: the existing report limit | Not load-tested |
| Email links | Open the portal, which requires sign-in | Link tested |
| Signatures | The PDF shows names, decisions and times, and says it is system-generated. No signature is drawn or imitated | Browser |

## Audit events
`outpass_audit_logs` cannot be changed or deleted (trigger).
- **Application:** submitted, cancelled, reassigned, revoked, expired
- **Decisions:** `mentor.`, `hod.` and `dean.` `approved` / `rejected`
- **Warden:** notified, acknowledged
- **Document:** generated, downloaded
- **Reports:** exported, delivery retried
- **Configuration:** assignments, schools, types, policy and schedules. These also appear in the general admin audit log

## To check before going live
- `APP_PUBLIC_URL` must be the address users open, because email links use it.
- An independent security review or penetration test has **not** been done.
