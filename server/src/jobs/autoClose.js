import { withTransaction } from '../config/db.js';
import { closeBySystem } from '../modules/complaints/complaintActions.service.js';
import * as complaintsRepository from '../modules/complaints/complaints.repository.js';
import { getAutoCloseSettings } from '../modules/settings/settings.service.js';

/**
 * Close finished complaints automatically, per the admin's auto-close policy:
 *   verified (student confirmed)  → closed after `afterVerifiedDays`
 *   resolved (no confirmation)    → closed after `afterResolvedDays`
 * The student can still reopen a closed complaint within the reopen window,
 * and the same ticket is kept. Rows are claimed with SKIP LOCKED.
 * @returns {Promise<number>} complaints closed
 */
export async function autoCloseComplaints({ limit = 100 } = {}) {
  const policy = await getAutoCloseSettings();
  if (!policy.enabled) return 0;
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT c.id, c.status FROM complaints c
        WHERE c.deleted_at IS NULL
          AND ((c.status = 'verified' AND c.verified_at < now() - make_interval(days => $1))
            OR (c.status = 'resolved' AND c.resolved_at < now() - make_interval(days => $2)))
        ORDER BY c.id LIMIT $3
        FOR UPDATE SKIP LOCKED`,
      [policy.afterVerifiedDays, policy.afterResolvedDays, limit],
    );
    let closed = 0;
    for (const row of rows) {
      const complaint = await complaintsRepository.lockComplaint(row.id, db);
      const note =
        complaint.status === 'verified'
          ? `Closed automatically ${policy.afterVerifiedDays} day(s) after the student confirmed the fix.`
          : `Closed automatically: no response ${policy.afterResolvedDays} day(s) after resolution.`;
      if (await closeBySystem(db, complaint, note)) closed += 1;
    }
    return closed;
  });
}
