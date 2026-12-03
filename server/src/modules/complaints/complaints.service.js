import { env } from '../../config/env.js';
import { withTransaction } from '../../config/db.js';
import { COMPLAINT_STATUS, PRIORITIES, STATUS_GROUPS } from '../../constants/complaints.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { ALLOWED_IMAGE_TYPES } from '../../utils/imageTypes.js';
import { pageMeta, pagination } from '../../utils/request.js';
import * as categoriesRepository from '../categories/categories.repository.js';
import * as notifications from '../notifications/notifications.service.js';
import * as roomsRepository from '../rooms/rooms.repository.js';
import { getMaxComplaintImages, getSlaHours } from '../settings/settings.service.js';
import { getUserProfile } from '../users/users.service.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { discardImages, inspectImages, storeImages } from './complaintImages.js';
import * as complaintsRepository from './complaints.repository.js';
import { listComplaints } from './complaints.query.js';
import { complaintTitle, toComplaintSummary, toListItem } from './complaints.mapper.js';

export function formatTicketId(year, sequence) {
  return `HMD-${year}-${String(sequence).padStart(5, '0')}`;
}

const noRoom = () =>
  ApiError.conflict(
    'No room is linked to your account yet. Scan the hostel QR code or contact the hostel office.',
    'NO_ROOM',
  );

// ─── Form options ───────────────────────────────────────────────────────────

export async function getComplaintFormOptions() {
  return {
    categories: await categoriesRepository.listActiveCatalogue(),
    priorities: PRIORITIES,
    uploads: {
      maxImages: await getMaxComplaintImages(),
      maxSizeMb: env.MAX_UPLOAD_MB,
      allowedTypes: ALLOWED_IMAGE_TYPES,
    },
  };
}

// ─── Create ─────────────────────────────────────────────────────────────────

async function resolveProblem(categoryId, problemId, customProblem) {
  const category = await categoriesRepository.findCategory(categoryId);
  if (!category || !category.is_active || category.deleted_at) {
    throw ApiError.validation('Please choose an available category.', {
      categoryId: 'This category is not available. Please choose another.',
    });
  }
  const problem = await categoriesRepository.findProblemInCategory(categoryId, problemId);
  if (!problem || !problem.is_active || problem.deleted_at) {
    throw ApiError.validation('Please choose the problem from the list.', {
      problemId: 'Choose one of the problems listed for this category',
    });
  }
  if (problem.is_other && (!customProblem || customProblem.length < 3)) {
    throw ApiError.validation('Please describe the problem.', {
      customProblem: 'Describe the problem in a few words (at least 3 characters)',
    });
  }
  return { category, problem, customProblem: problem.is_other ? customProblem : null };
}

/**
 * Create a complaint for the signed-in student. Room and student come from the
 * account, never from the request. Photos are written to private storage first
 * and removed again if the database transaction fails.
 */
export async function createStudentComplaint(user, input, files = []) {
  const images = inspectImages(files, await getMaxComplaintImages());

  const assignment = await roomsRepository.findCurrentAssignment(user.id);
  if (!assignment) throw noRoom();

  const { category, problem, customProblem } = await resolveProblem(input.categoryId, input.problemId, input.customProblem);
  const slaHours = (await getSlaHours())[input.priority];
  const dueAt = new Date(Date.now() + slaHours * 3600_000);

  const saved = await storeImages(images);
  try {
    const complaintId = await withTransaction(async (client) => {
      const year = new Date().getFullYear();
      const ticketId = formatTicketId(year, await complaintsRepository.nextTicketNumber(year, client));
      const created = await complaintsRepository.insertComplaint(
        {
          ticketId,
          studentId: user.id,
          roomId: assignment.room_id,
          categoryId: category.id,
          problemId: problem.id,
          categoryName: category.name,
          problemTitle: problem.title,
          customProblem,
          description: input.description,
          priority: input.priority,
          dueAt,
        },
        client,
      );
      await complaintsRepository.insertStatusHistory(
        { complaintId: created.id, toStatus: COMPLAINT_STATUS.SUBMITTED, changedBy: user.id, actorRole: ROLES.STUDENT },
        client,
      );
      await complaintsRepository.insertImages(
        saved.map((image) => ({ ...image, complaintId: created.id, uploadedBy: user.id, kind: 'complaint' })),
        client,
      );

      const context = await complaintsRepository.findNotificationContext(created.id, client);
      const student = await getUserProfile(user.id, client);
      await notifications.complaintEvent(client, 'submitted', {
        complaint: {
          id: created.id,
          ticketId,
          title: customProblem || problem.title,
          studentId: user.id,
          priority: input.priority,
        },
        studentName: student.fullName,
        location: context.location,
      });
      return created.id;
    });

    return getStudentComplaint(user.id, complaintId);
  } catch (err) {
    await discardImages(saved);
    throw err;
  }
}

// ─── Read (student) ─────────────────────────────────────────────────────────

export function getStudentComplaint(studentId, complaintId) {
  return loadComplaintDetail(complaintId, { id: studentId, role: ROLES.STUDENT });
}

export async function listStudentComplaints(studentId, query) {
  const page = pagination(query, 10);
  const { rows, total } = await listComplaints({
    scope: { studentId },
    filters: query,
    sort: query.sort ?? 'newest',
    limit: page.pageSize,
    offset: page.offset,
  });
  return { items: rows.map(toListItem), meta: pageMeta(page, total) };
}

export async function findStudentTicket(studentId, ticketId) {
  const match = await complaintsRepository.findTicketForStudent(ticketId, studentId);
  if (!match) {
    throw ApiError.notFound(`No complaint with ticket ${ticketId.toUpperCase()} was found on your account.`, 'TICKET_NOT_FOUND');
  }
  return { id: match.id };
}

export async function getStudentDashboard(studentId) {
  const [statusRows, recentRows] = await Promise.all([
    complaintsRepository.countByStatusForStudent(studentId),
    complaintsRepository.listRecentForStudent(studentId, 5),
  ]);

  const byStatus = Object.fromEntries(Object.values(COMPLAINT_STATUS).map((status) => [status, 0]));
  for (const row of statusRows) byStatus[row.status] = row.total;
  const sum = (statuses) => statuses.reduce((total, status) => total + byStatus[status], 0);

  return {
    counts: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      pending: sum(STATUS_GROUPS.pending),
      inProgress: sum(STATUS_GROUPS.inProgress),
      resolved: sum(STATUS_GROUPS.resolved),
      closed: sum(STATUS_GROUPS.closed),
      byStatus,
    },
    recent: recentRows.map(toComplaintSummary),
  };
}

export async function getStudentFeedbackOverview(studentId) {
  const { pending, given } = await complaintsRepository.listStudentFeedback(studentId);
  return {
    pending: pending.map(toComplaintSummary),
    given: given.map((row) => ({
      id: row.id,
      rating: row.rating,
      comments: row.comments,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      staffName: row.staff_name,
      complaint: {
        id: row.complaint_id,
        ticketId: row.ticket_id,
        title: complaintTitle(row),
        categoryName: row.category_name,
        categoryIcon: row.category_icon,
      },
    })),
  };
}
