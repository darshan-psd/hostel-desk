import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { listComplaints } from './complaints.query.js';
import { toListItem } from './complaints.mapper.js';

export async function getStaffDashboard(staffId) {
  const { rows } = await pool.query(
    `SELECT count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status IN ('assigned', 'accepted')) AS assigned,
            count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status = 'in_progress') AS in_progress,
            count(DISTINCT c.id) FILTER (WHERE a.completed_at IS NOT NULL) AS completed,
            count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status = 'admin_review') AS awaiting_review,
            count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status IN ${SQL.DONE}) AS approved
       FROM complaint_assignments a
       JOIN complaints c ON c.id = a.complaint_id AND c.deleted_at IS NULL
      WHERE a.staff_id = $1`,
    [staffId],
  );
  const recent = await listComplaints({ scope: { staffId, staffView: 'active' }, sort: 'priority', limit: 6, offset: 0 });
  const counts = rows[0];
  return {
    counts: {
      assigned: counts.assigned,
      inProgress: counts.in_progress,
      completed: counts.completed,
      awaitingReview: counts.awaiting_review,
      approved: counts.approved,
    },
    active: recent.rows.map(toListItem),
  };
}

export async function listStaffComplaints(staffId, query) {
  const page = pagination(query, 10);
  const view = query.view ?? 'active';
  const { rows, total } = await listComplaints({
    scope: { staffId, staffView: view },
    filters: query,
    sort: query.sort ?? (view === 'completed' ? 'updated' : 'priority'),
    limit: page.pageSize,
    offset: page.offset,
  });
  return { items: rows.map(toListItem), meta: pageMeta(page, total) };
}

export function getStaffComplaint(actor, complaintId) {
  return loadComplaintDetail(complaintId, actor);
}
