import { PRIORITY_LABELS } from '../../constants/complaints.js';
import { ROLES } from '../../constants/roles.js';
import { logger } from '../../utils/logger.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { getEmailEvents } from '../settings/settings.service.js';
import * as notificationsRepository from './notifications.repository.js';

/**
 * In-app notifications (+ queued email). Every event is written inside the
 * caller's transaction, so a notification exists exactly when the change that
 * caused it does.
 *
 * Email uses a transactional outbox: a notification_deliveries row is queued in
 * the same transaction and the delivery worker (jobs/emailDeliveryWorker.js)
 * sends it after commit, with retries. A slow or failing mail server therefore
 * never blocks, loses or rolls back the action. Which events email is set by
 * the admin ("notifications.email_events"); the mapping is below.
 *
 * Duplicate prevention: notifications carry a dedupe key where an event must
 * only ever be announced once (e.g. "complaint:42:submitted"); a unique index
 * makes a repeat insert a no-op, and deliveries are unique per notification.
 */
export const EMAIL_EVENT_BY_TYPE = Object.freeze({
  'complaint.new': 'submitted',
  'complaint.high_priority': 'submitted',
  'complaint.emergency': 'submitted',
  'complaint.assigned_to_you': 'assigned',
  'complaint.reassigned_to_you': 'assigned',
  'complaint.supervisor_assigned': 'supervisor_assigned',
  'complaint.resolved': 'resolved',
  'complaint.reopened': 'reopened',
  'complaint.escalated': 'escalated',
  'complaint.closed': 'closed',
  'outpass.awaiting_approval': 'outpass',
  'outpass.progress': 'outpass',
  'outpass.approved': 'outpass',
  'outpass.rejected': 'outpass',
  'outpass.warden_informed': 'outpass',
  'outpass.cancelled': 'outpass',
  'outpass.revoked': 'outpass',
  'outpass.missing_assignment': 'outpass',
});
export const EMAIL_NOTIFICATION_TYPES = new Set(Object.keys(EMAIL_EVENT_BY_TYPE));

const PORTAL = {
  admin: 'admin',
  warden: 'warden',
  estate_manager: 'estate',
  supervisor: 'supervisor',
  staff: 'staff',
  student: 'student',
};
const complaintLink = (role, complaintId) => `/${PORTAL[role] ?? role}/complaints/${complaintId}`;

async function emailEnabledTypes() {
  try {
    const events = await getEmailEvents();
    return new Set(Object.entries(EMAIL_EVENT_BY_TYPE).filter(([, event]) => events[event] !== false).map(([type]) => type));
  } catch (err) {
    logger.warn(`Could not read email settings, using defaults: ${err.message}`);
    return EMAIL_NOTIFICATION_TYPES;
  }
}

/**
 * @param {import('pg').PoolClient} db
 * @param {Array<{ userId: number, role: string }>} recipients
 * @param {{ type: string, title: string, message: string, complaintId?: number, link?: string|null, data?: object, dedupeKey?: string }} payload
 *   Complaint notifications open the complaint in the recipient's own portal. Pass `link: null`
 *   when the recipient can no longer open it.
 */
async function send(db, recipients, payload) {
  const seen = new Set();
  const rows = [];
  for (const { userId, role } of recipients) {
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    const link = payload.complaintId && payload.link === undefined ? complaintLink(role, payload.complaintId) : payload.link;
    rows.push({ ...payload, userId, link });
  }
  if (!rows.length) return [];
  const inserted = await notificationsRepository.insertNotifications(rows, db);
  const emailTypes = await emailEnabledTypes();
  const forEmail = inserted.filter((notification) => emailTypes.has(notification.type));
  if (forEmail.length) await notificationsRepository.queueEmailDeliveries(forEmail, db);
  return inserted;
}

// ─── Recipients ─────────────────────────────────────────────────────────────

async function admins(db, excludeUserId) {
  const ids = await notificationsRepository.listActiveAdminIds(db);
  return ids.filter((id) => id !== excludeUserId).map((userId) => ({ userId, role: ROLES.ADMIN }));
}

/** Wardens of the complaint's hostel/block and the estate managers responsible for its department. */
async function management(db, ctx, { roles = [ROLES.WARDEN, ROLES.ESTATE_MANAGER], excludeUserId } = {}) {
  if (!ctx.hostelId) return [];
  const rows = await notificationsRepository.listResponsibleManagers(
    { hostelId: ctx.hostelId, blockId: ctx.blockId, departmentId: ctx.departmentId, roles },
    db,
  );
  return rows.filter((row) => row.id !== excludeUserId).map((row) => ({ userId: row.id, role: row.role }));
}

const supervisor = (id, excludeUserId) => (id && id !== excludeUserId ? [{ userId: id, role: ROLES.SUPERVISOR }] : []);
const student = (complaint) => [{ userId: complaint.studentId, role: ROLES.STUDENT }];
const staffMember = (id) => (id ? [{ userId: id, role: ROLES.STAFF }] : []);
const quote = (text) => `"${text.length > 80 ? `${text.slice(0, 77)}…` : text}"`;

/** Admins, plus the responsible wardens / estate managers / supervisor, minus the actor. */
async function oversight(db, ctx, { excludeUserId, includeSupervisor = true } = {}) {
  return [
    ...(await admins(db, excludeUserId)),
    ...(await management(db, ctx, { excludeUserId })),
    ...(includeSupervisor ? supervisor(ctx.supervisorId, excludeUserId) : []),
  ];
}

/**
 * Notify everyone affected by a complaint event.
 *
 * @param {import('pg').PoolClient} db
 * @param {string} event
 * @param {{
 *   complaint: { id: number, ticketId: string, title: string, studentId: number, priority: string, category?: string, description?: string|null },
 *   actor?: { id: number, fullName: string, role: string },
 *   context?: object, staffId?: number, staffName?: string, previousStaffId?: number,
 *   supervisorId?: number, supervisorName?: string, departmentName?: string,
 *   note?: string|null, location?: string, studentName?: string, previousPriority?: string,
 *   remark?: { visibility: string, isImportant: boolean }, escalationLevel?: number
 * }} ctx
 * @returns {Promise<{ missingRecipients?: string[] }>}
 */
export async function complaintEvent(db, event, ctx) {
  const { complaint, note } = ctx;
  const routing = ctx.context ?? {};
  const t = complaint.ticketId;
  const what = quote(complaint.title);
  const base = { complaintId: complaint.id, data: { ticketId: t, event } };
  const withNote = (message) => (note ? `${message} Note: ${note}` : message);
  const actorId = ctx.actor?.id;

  switch (event) {
    case 'submitted': {
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.submitted',
        title: `Complaint ${t} submitted`,
        message: `We've received your complaint about ${what}. Your complaint token is ${t}.`,
        dedupeKey: `complaint:${complaint.id}:submitted`,
      });
      const variants = {
        emergency: { type: 'complaint.emergency', title: `Emergency: ${complaint.title} (${t})` },
        high: { type: 'complaint.high_priority', title: `High priority: ${complaint.title} (${t})` },
      };
      const adminRecipients = await admins(db);
      const wardens = await management(db, routing, { roles: [ROLES.WARDEN] });
      const estateManagers = await management(db, routing, { roles: [ROLES.ESTATE_MANAGER] });
      const missingRecipients = [
        !adminRecipients.length && 'admin',
        !wardens.length && 'warden',
        !estateManagers.length && 'estate_manager',
      ].filter(Boolean);

      await send(db, [...adminRecipients, ...wardens, ...estateManagers, ...supervisor(routing.supervisorId)], {
        ...base,
        ...(variants[complaint.priority] ?? { type: 'complaint.new', title: `New complaint ${t}` }),
        message: `${routing.studentName} reported ${what} in ${routing.location}.`,
        dedupeKey: `complaint:${complaint.id}:submitted`,
        // Details for the "New Hostel Complaint" email.
        data: {
          ...base.data,
          title: complaint.title,
          category: complaint.category ?? null,
          stateClassification: routing.stateClassification ?? null,
          priority: complaint.priority,
          description: complaint.description ?? null,
          studentName: routing.studentName,
          registerNumber: routing.registerNumber,
          hostel: routing.hostelName,
          block: routing.blockName,
          floor: routing.floor,
          roomNumber: routing.roomNumber,
          department: routing.departmentName ?? null,
          submittedAt: routing.submittedAt,
        },
      });

      if (missingRecipients.length) {
        logger.warn(`Complaint ${t}: no active ${missingRecipients.join(', ')} recipient configured for ${routing.location}.`);
        await send(db, adminRecipients, {
          ...base,
          type: 'system.missing_recipient',
          title: `No ${missingRecipients.map((role) => role.replace('_', ' ')).join(' / ')} for ${routing.hostelName}`,
          message: `Complaint ${t} could not be sent to a ${missingRecipients.join(', ').replace('_', ' ')}: none is assigned to ${routing.location}. Assign one under Users.`,
          dedupeKey: `complaint:${complaint.id}:missing_recipient`,
        });
      }
      return { missingRecipients };
    }
    case 'reviewed':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.reviewed',
        title: `${t} under review`,
        message: withNote(`The hostel office is reviewing your complaint about ${what}.`),
      });
      return {};
    case 'forwarded':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.forwarded',
        title: `${t} forwarded`,
        message: `Your complaint about ${what} has been forwarded to ${ctx.departmentName ?? 'the responsible department'}.`,
      });
      if (ctx.supervisorId) {
        await send(db, supervisor(ctx.supervisorId, actorId), {
          ...base,
          type: 'complaint.supervisor_assigned',
          title: `Complaint assigned to you: ${t}`,
          message: withNote(`${what} in ${routing.location}. Priority: ${PRIORITY_LABELS[complaint.priority]}. Assign staff to it.`),
          data: {
            ...base.data,
            title: complaint.title,
            priority: complaint.priority,
            category: complaint.category ?? null,
            location: routing.location,
            studentName: routing.studentName,
            description: complaint.description ?? null,
            note: note ?? null,
            assignedBy: ctx.actor?.fullName ?? null,
            role: 'supervisor',
          },
        });
      }
      return {};
    case 'assigned':
    case 'reassigned':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.assigned',
        title: `Staff assigned to ${t}`,
        message: `${ctx.staffName} will handle ${what}.`,
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: event === 'reassigned' ? 'complaint.reassigned_to_you' : 'complaint.assigned_to_you',
        title: `New complaint assigned: ${t}`,
        message: withNote(`${what} in ${ctx.location}. Priority: ${PRIORITY_LABELS[complaint.priority]}.`),
        data: {
          ...base.data,
          title: complaint.title,
          priority: complaint.priority,
          category: ctx.category ?? null,
          location: ctx.location,
          studentName: ctx.studentName ?? null,
          description: ctx.description ?? null,
          note: note ?? null,
          assignedBy: ctx.actor?.fullName ?? null,
        },
      });
      if (event === 'reassigned' && ctx.previousStaffId && ctx.previousStaffId !== ctx.staffId) {
        await send(db, staffMember(ctx.previousStaffId), {
          ...base,
          link: ctx.previousStaffKeepsAccess ? undefined : null,
          type: 'complaint.reassigned_away',
          title: `${t} reassigned`,
          message: `${what} has been reassigned to another staff member and no longer needs your action.`,
        });
      }
      return {};
    case 'accepted':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.accepted',
        title: `${t} accepted`,
        message: `${ctx.staffName} has accepted your complaint about ${what}.`,
      });
      return {};
    case 'started':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.started',
        title: `Work started on ${t}`,
        message: `${ctx.staffName} has started work on ${what}.`,
      });
      return {};
    case 'completed':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.completed',
        title: `Work completed on ${t}`,
        message: `The work on ${what} is complete. The supervisor will verify it shortly.`,
      });
      // Verification goes to the supervisor; admins see it when there is no supervisor.
      await send(db, routing.supervisorId ? supervisor(routing.supervisorId) : await admins(db), {
        ...base,
        type: 'complaint.awaiting_review',
        title: `Verification needed: ${t}`,
        message: withNote(`${ctx.staffName} marked ${what} as completed.`),
      });
      return {};
    case 'resolved':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.resolved',
        title: `${t} resolved`,
        message: `Your complaint about ${what} has been resolved. Please confirm the fix or reopen it if the problem remains.`,
        data: { ...base.data, title: complaint.title, note: note ?? null },
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.approved',
        title: `${t} verified`,
        message: `Your work on ${what} was verified.`,
      });
      return {};
    case 'verified':
      await send(db, await oversight(db, routing, { excludeUserId: actorId }), {
        ...base,
        type: 'complaint.verified',
        title: `${t} confirmed by the student`,
        message: withNote(`${routing.studentName} confirmed that ${what} is fixed.`),
      });
      return {};
    case 'closed':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.closed',
        title: `${t} closed`,
        message: withNote(`Your complaint about ${what} has been closed. You can reopen it if the problem returns.`),
        data: { ...base.data, title: complaint.title, note: note ?? null },
      });
      return {};
    case 'rework':
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.rework',
        title: `More work needed on ${t}`,
        message: withNote(`${ctx.actor?.fullName ?? 'Your supervisor'} reviewed ${what} and asked for more work.`),
      });
      return {};
    case 'rejected':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.rejected',
        title: `${t} rejected`,
        message: withNote(`Your complaint about ${what} was rejected by the hostel office.`),
      });
      return {};
    case 'cancelled':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.cancelled',
        title: `${t} cancelled`,
        message: withNote(`Your complaint about ${what} was cancelled by the hostel office.`),
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        link: ctx.staffKeepsAccess ? undefined : null,
        type: 'complaint.cancelled',
        title: `${t} cancelled`,
        message: withNote(`${what} was cancelled and no longer needs your action.`),
      });
      return {};
    case 'reopened': {
      const byStudent = ctx.actor?.role === ROLES.STUDENT;
      const reopenNumber = ctx.reopenNumber ?? 1;
      await send(db, await oversight(db, routing, { excludeUserId: actorId }), {
        ...base,
        type: 'complaint.reopened',
        title: `Reopened: ${t}`,
        message: withNote(`${byStudent ? `${routing.studentName ?? ctx.studentName} reopened` : `${ctx.actor?.fullName} reopened`} ${what} (reopen #${reopenNumber}).`),
        dedupeKey: `complaint:${complaint.id}:reopened:${reopenNumber}`,
        data: { ...base.data, title: complaint.title, note: note ?? null, location: routing.location, reopenNumber },
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.reopened',
        title: `Reopened: ${t}`,
        message: withNote(`${what} has been reopened.`),
      });
      if (!byStudent) {
        await send(db, student(complaint), {
          ...base,
          type: 'complaint.reopened',
          title: `${t} reopened`,
          message: withNote(`The hostel office reopened your complaint about ${what}.`),
        });
      }
      return {};
    }
    case 'escalated':
      await send(db, [...(await admins(db, actorId)), ...(await management(db, routing, { roles: [ROLES.ESTATE_MANAGER, ROLES.WARDEN], excludeUserId: actorId })), ...supervisor(routing.supervisorId, actorId)], {
        ...base,
        type: 'complaint.escalated',
        title: `Escalated (level ${ctx.escalationLevel}): ${t}`,
        message: withNote(`${ctx.actor?.fullName} escalated ${what} in ${routing.location}.`),
        dedupeKey: `complaint:${complaint.id}:escalated:${ctx.escalationLevel}`,
        data: { ...base.data, title: complaint.title, note: note ?? null, location: routing.location, escalationLevel: ctx.escalationLevel },
      });
      return {};
    case 'priority_changed':
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.priority_changed',
        title: `Priority changed: ${t}`,
        message: `${what} is now ${PRIORITY_LABELS[complaint.priority]} priority (was ${PRIORITY_LABELS[ctx.previousPriority]}).`,
      });
      return {};
    case 'remark': {
      const { visibility, isImportant } = ctx.remark;
      if (visibility !== 'admin_only') {
        await send(db, staffMember(ctx.staffId), {
          ...base,
          type: 'complaint.admin_remark',
          title: `New remark on ${t}`,
          message: `${ctx.actor.fullName}: ${quote(note)}`,
        });
      }
      if (visibility === 'all' && isImportant) {
        await send(db, student(complaint), {
          ...base,
          type: 'complaint.important_remark',
          title: `Update on ${t}`,
          message: `The hostel office added a remark: ${quote(note)}`,
        });
      }
      return {};
    }
    case 'overdue':
      await send(db, [...(await admins(db)), ...supervisor(routing.supervisorId)], {
        ...base,
        type: 'complaint.overdue',
        title: `Overdue: ${t}`,
        message: `${what} (${PRIORITY_LABELS[complaint.priority]} priority) has passed its target resolution time.`,
        dedupeKey: `complaint:${complaint.id}:overdue:${ctx.dueAt ?? ''}`.slice(0, 120),
      });
      return {};
    default:
      throw new Error(`Unknown complaint event "${event}"`);
  }
}

/** Generic notification to explicit recipients (student lifecycle, reports). */
export async function notifyUsers(db, recipients, payload) {
  return send(db, recipients, payload);
}

export async function notifyAdmins(db, payload, { excludeUserId } = {}) {
  return send(db, await admins(db, excludeUserId), payload);
}

// ─── Reading notifications (any signed-in user, own only) ───────────────────

// Notifications from the removed complaint-limit page stay readable, but no longer link to it.
const openableLink = (link) => (link?.endsWith('/complaint-limits') ? null : link);

const toDto = (row) => ({
  id: row.id,
  type: row.type,
  title: row.title,
  message: row.message,
  complaintId: row.complaint_id,
  link: openableLink(row.link),
  isRead: Boolean(row.read_at),
  readAt: row.read_at,
  createdAt: row.created_at,
});

export async function listNotifications(userId, query) {
  const page = pagination(query, 20);
  const [{ rows, total }, unread] = await Promise.all([
    notificationsRepository.listForUser(userId, { unreadOnly: query.unread === true, limit: page.pageSize, offset: page.offset }),
    notificationsRepository.unreadCount(userId),
  ]);
  return { items: rows.map(toDto), unreadCount: unread, meta: pageMeta(page, total) };
}

export const unreadCount = notificationsRepository.unreadCount;
export const markRead = notificationsRepository.markRead;
export const markAllRead = notificationsRepository.markAllRead;
