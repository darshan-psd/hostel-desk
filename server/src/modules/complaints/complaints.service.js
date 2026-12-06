import { env } from '../../config/env.js';
import { withTransaction } from '../../config/db.js';
import { COMPLAINT_STATUS, PRIORITIES, STATUS_GROUPS, TICKET_PREFIX } from '../../constants/complaints.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { ALLOWED_IMAGE_TYPES } from '../../utils/imageTypes.js';
import { pageMeta, pagination } from '../../utils/request.js';
import * as categoriesRepository from '../categories/categories.repository.js';
import * as notifications from '../notifications/notifications.service.js';
import * as roomsRepository from '../rooms/rooms.repository.js';
import { getMaxComplaintImages, getSlaHours } from '../settings/settings.service.js';
import { getUserProfile } from '../users/users.service.js';
import { zonedParts } from '../../utils/time.js';
import { pool } from '../../config/db.js';
import { checkLimitAfterSubmission } from '../complaint-limits/complaintLimits.service.js';
import { routeNewComplaint } from './routing.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { discardImages, inspectImages, storeImages } from './complaintImages.js';
import * as complaintsRepository from './complaints.repository.js';
import { listComplaints } from './complaints.query.js';
import { complaintTitle, toComplaintSummary, toListItem } from './complaints.mapper.js';

/** Complaint token, e.g. HHD-2026-000001. Sequence numbers come from an atomic per-year counter. */
export function formatTicketId(year, sequence) {
  return `${TICKET_PREFIX}-${year}-${String(sequence).padStart(6, '0')}`;
}

const noRoom = () =>
  ApiError.conflict(
    'No room is linked to your account yet. Scan the hostel QR code or contact the hostel office.',
    'NO_ROOM',
  );

// ─── Form options ───────────────────────────────────────────────────────────

export async function getComplaintFormOptions(studentId) {
  // Tell the form up front if an admin has restricted this student (only emergencies are accepted).
  const restriction = studentId
    ? (await pool.query('SELECT complaint_restricted, complaint_restriction_reason FROM students WHERE user_id = $1', [studentId])).rows[0]
    : null;
  return {
    restriction: { restricted: restriction?.complaint_restricted ?? false, reason: restriction?.complaint_restriction_reason ?? null },
    categories: await categoriesRepository.listActiveCatalogue(),
    stateClassifications: (await categoriesRepository.listActiveStateClassifications()).map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
    })),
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

/** Food (and any category configured for it) needs the mess / regional menu section. */
async function resolveStateClassification(category, stateClassificationId) {
  if (!category.requires_state_classification) return null;
  if (!stateClassificationId) {
    throw ApiError.validation('Choose the mess / menu section.', {
      stateClassificationId: 'Choose the mess or regional menu section (e.g. Tamil Nadu, Andhra Pradesh, Kerala)',
    });
  }
  const classification = await categoriesRepository.findActiveStateClassification(stateClassificationId);
  if (!classification) {
    throw ApiError.validation('Choose an available menu section.', { stateClassificationId: 'This menu section is not available' });
  }
  return classification;
}

/** Account status, and an admin-approved complaint restriction (emergencies always allowed). */
async function assertStudentMayComplain(studentId, priority) {
  const { rows } = await pool.query(
    `SELECT s.account_status, s.complaint_restricted, s.complaint_restriction_reason, u.is_active
       FROM students s JOIN users u ON u.id = s.user_id WHERE s.user_id = $1`,
    [studentId],
  );
  const student = rows[0];
  if (!student || !student.is_active || student.account_status !== 'active') {
    throw ApiError.forbidden('Your account is not active, so new complaints cannot be submitted. Please contact the hostel office.', 'ACCOUNT_DISABLED');
  }
  if (student.complaint_restricted && priority !== 'emergency') {
    throw ApiError.forbidden(
      'New complaints from your account are temporarily restricted by the hostel office. Emergencies can still be reported (choose Emergency priority), or contact the hostel office directly.',
      'COMPLAINTS_RESTRICTED',
    );
  }
}

/**
 * Create a complaint for the signed-in student. Room and student come from the
 * account, never from the request. Photos are written to private storage first
 * and removed again if the database transaction fails.
 */
export async function createStudentComplaint(user, input, files = []) {
  await assertStudentMayComplain(user.id, input.priority);
  const images = inspectImages(files, await getMaxComplaintImages());

  const assignment = await roomsRepository.findCurrentAssignment(user.id);
  if (!assignment) throw noRoom();

  const { category, problem, customProblem } = await resolveProblem(input.categoryId, input.problemId, input.customProblem);
  const classification = await resolveStateClassification(category, input.stateClassificationId);
  const route = await routeNewComplaint(category);
  const slaHours = (await getSlaHours())[input.priority];
  const dueAt = new Date(Date.now() + slaHours * 3600_000);

  const saved = await storeImages(images);
  try {
    const complaintId = await withTransaction(async (client) => {
      const { year } = zonedParts();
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
          departmentId: route.departmentId,
          supervisorId: route.supervisorId,
          stateClassificationId: classification?.id ?? null,
          stateClassificationName: classification?.name ?? null,
        },
        client,
      );
      await complaintsRepository.insertStatusHistory(
        {
          complaintId: created.id,
          toStatus: COMPLAINT_STATUS.SUBMITTED,
          changedBy: user.id,
          actorRole: ROLES.STUDENT,
          event: 'submitted',
          metadata: { departmentId: route.departmentId, supervisorId: route.supervisorId },
        },
        client,
      );
      if (route.supervisorId) {
        await complaintsRepository.insertStatusHistory(
          {
            complaintId: created.id,
            fromStatus: COMPLAINT_STATUS.SUBMITTED,
            toStatus: COMPLAINT_STATUS.SUBMITTED,
            changedBy: null,
            actorRole: 'system',
            event: 'supervisor_assigned',
            note: `Routed to ${route.departmentName}`,
            metadata: { departmentId: route.departmentId, supervisorId: route.supervisorId },
          },
          client,
        );
      }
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
          category: category.name,
          description: input.description,
        },
        context: { ...context, studentName: student.fullName },
      });
      // Complaint-limit monitoring: never blocks; alerts management once per period when exceeded.
      await checkLimitAfterSubmission(client, user.id, context);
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

  const restriction = await pool.query(
    'SELECT complaint_restricted, complaint_restriction_reason, account_status FROM students WHERE user_id = $1',
    [studentId],
  );
  return {
    account: {
      status: restriction.rows[0]?.account_status ?? 'active',
      complaintRestricted: restriction.rows[0]?.complaint_restricted ?? false,
      restrictionReason: restriction.rows[0]?.complaint_restriction_reason ?? null,
    },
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
