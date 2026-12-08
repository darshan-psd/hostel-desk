import { ADMIN_STATUS_GROUPS, COMPLAINT_STATUSES, PRIORITIES } from '../../constants/complaints.js';
import * as dashboardRepository from './dashboard.repository.js';

const toMap = (rows, key, keys) => Object.fromEntries(keys.map((k) => [k, rows.find((row) => row[key] === k)?.total ?? 0]));

export async function getAdminDashboard() {
  const [statusRows, openPriorityRows, allPriorityRows, overdue, categories, hostels, blocks, monthly, workload, urgent] =
    await Promise.all([
      dashboardRepository.statusCounts(),
      dashboardRepository.priorityCounts({ openOnly: true }),
      dashboardRepository.priorityCounts(),
      dashboardRepository.overdueCount(),
      dashboardRepository.byCategory(),
      dashboardRepository.byHostel(),
      dashboardRepository.byBlock(),
      dashboardRepository.monthlyTrend(12),
      dashboardRepository.staffWorkload(),
      dashboardRepository.urgentOpen(),
    ]);

  const byStatus = toMap(statusRows, 'status', COMPLAINT_STATUSES);
  const sum = (statuses) => statuses.reduce((total, status) => total + byStatus[status], 0);
  const openPriority = toMap(openPriorityRows, 'priority', PRIORITIES);

  return {
    cards: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      pending: sum(ADMIN_STATUS_GROUPS.pending),
      assigned: sum(ADMIN_STATUS_GROUPS.assigned),
      inProgress: sum(ADMIN_STATUS_GROUPS.inProgress),
      completed: sum(ADMIN_STATUS_GROUPS.awaitingReview),
      resolved: sum(ADMIN_STATUS_GROUPS.resolved),
      highPriority: openPriority.high,
      emergency: openPriority.emergency,
      overdue,
    },
    charts: {
      byStatus,
      byPriority: toMap(allPriorityRows, 'priority', PRIORITIES),
      byCategory: categories.map((row) => ({ id: row.id, name: row.name, total: row.total, open: row.open })),
      byHostel: hostels.map((row) => ({ id: row.id, name: row.name, code: row.code, total: row.total, open: row.open })),
      byBlock: blocks.map((row) => ({ id: row.id, hostelId: row.hostel_id, name: `${row.hostel_code} · ${row.name}`, total: row.total, open: row.open })),
      monthly: monthly.map((row) => ({ month: row.month, submitted: row.submitted, resolved: row.resolved })),
      staffWorkload: workload.map((row) => ({
        id: row.id,
        name: row.full_name,
        staffCode: row.staff_code,
        availability: row.availability,
        waiting: row.waiting,
        inProgress: row.in_progress,
        awaitingReview: row.awaiting_review,
      })),
    },
    urgent: urgent.map((row) => ({
      id: row.id,
      ticketId: row.ticket_id,
      title: row.custom_problem || row.problem_title,
      priority: row.priority,
      status: row.status,
      createdAt: row.created_at,
      dueAt: row.due_at,
      isOverdue: row.is_overdue,
      location: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`,
    })),
  };
}
