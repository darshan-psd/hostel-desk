import * as reportsRepository from './reports.repository.js';

const groupRow = (row) => ({
  id: row.id,
  name: row.name,
  total: row.total,
  open: row.open,
  resolved: row.resolved,
  overdue: row.overdue,
  avgResolutionHours: row.avg_resolution_hours,
});

const complaintRow = (row) => ({
  id: row.id,
  ticketId: row.ticket_id,
  title: row.custom_problem || row.problem_title,
  priority: row.priority,
  status: row.status,
  createdAt: row.created_at,
  dueAt: row.due_at ?? null,
  reopenCount: row.reopen_count ?? null,
  staffName: row.staff_name ?? null,
  location: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`,
});

/** Every report section for one date range / hostel, in a single response. */
export async function getReport(filters) {
  const [summary, byCategory, byHostel, byBlock, byRoom, byPriority, monthly, staff, overdue, reopened, feedback] =
    await Promise.all([
      reportsRepository.summary(filters),
      reportsRepository.grouped(filters, 'category'),
      reportsRepository.grouped(filters, 'hostel'),
      reportsRepository.grouped(filters, 'block'),
      reportsRepository.grouped(filters, 'room'),
      reportsRepository.grouped(filters, 'priority'),
      reportsRepository.monthly(filters),
      reportsRepository.staffReport(filters),
      reportsRepository.overdueList(filters),
      reportsRepository.reopenedList(filters),
      reportsRepository.feedbackReport(filters),
    ]);

  const ratingCounts = Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [rating, 0]));
  for (const row of feedback.distribution) ratingCounts[row.rating] = row.total;
  const feedbackTotal = Object.values(ratingCounts).reduce((a, b) => a + b, 0);
  const ratingSum = Object.entries(ratingCounts).reduce((sum, [rating, count]) => sum + Number(rating) * count, 0);

  return {
    filters,
    summary: {
      total: summary.total,
      open: summary.open,
      pending: summary.pending,
      overdue: summary.overdue,
      highOpen: summary.high_open,
      emergencyOpen: summary.emergency_open,
      highTotal: summary.high_total,
      emergencyTotal: summary.emergency_total,
      resolved: summary.resolved,
      closed: summary.closed,
      rejectedCancelled: summary.rejected_cancelled,
      reopened: summary.reopened,
      avgResolutionHours: summary.avg_resolution_hours,
      feedbackCount: feedbackTotal,
      avgRating: feedbackTotal ? Math.round((ratingSum / feedbackTotal) * 100) / 100 : null,
    },
    byCategory: byCategory.map(groupRow),
    byHostel: byHostel.map(groupRow),
    byBlock: byBlock.map(groupRow),
    byRoom: byRoom.map(groupRow),
    byPriority: byPriority.map(groupRow),
    monthly: monthly.map((row) => ({ month: row.month, submitted: row.submitted, resolved: row.resolved })),
    staff: staff.map((row) => ({
      id: row.id,
      name: row.full_name,
      staffCode: row.staff_code,
      category: row.category_name,
      isActive: row.is_active,
      open: row.open,
      inProgress: row.in_progress,
      completed: row.completed,
      resolved: row.resolved,
      avgResolutionHours: row.avg_resolution_hours,
      avgRating: row.avg_rating,
    })),
    overdue: overdue.map(complaintRow),
    reopened: reopened.map(complaintRow),
    feedback: {
      ratings: ratingCounts,
      recent: feedback.recent.map((row) => ({
        id: row.id,
        rating: row.rating,
        comments: row.comments,
        createdAt: row.created_at,
        complaint: { id: row.complaint_id, ticketId: row.ticket_id },
        studentName: row.student_name,
        staffName: row.staff_name,
      })),
    },
  };
}
