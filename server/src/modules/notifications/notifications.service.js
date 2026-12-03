import { PRIORITY_LABELS } from '../../constants/complaints.js';
import { pageMeta, pagination } from '../../utils/request.js';
import * as notificationsRepository from './notifications.repository.js';

/**
 * In-app notifications. Every event is written inside the caller's transaction,
 * so a notification exists exactly when the change that caused it does.
 *
 * Notification types listed in EMAIL_NOTIFICATION_TYPES also get an email:
 * a notification_deliveries row is queued in the same transaction and the
 * delivery worker (jobs/emailDeliveryWorker.js) sends it after commit, with
 * retries — so a slow or failing mail server never blocks or undoes the action.
 * SMS / WhatsApp can be added the same way with another channel.
 */
export const EMAIL_NOTIFICATION_TYPES = new Set([
  'complaint.assigned_to_you', // admin assigns a complaint to a staff member
  'complaint.reassigned_to_you', // admin reassigns a complaint to a staff member
]);

const complaintLink = (role, complaintId) => `/${role}/complaints/${complaintId}`;

async function send(db, recipients, payload) {
  const seen = new Set();
  const rows = [];
  for (const { userId, role } of recipients) {
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    rows.push({ ...payload, userId, link: payload.complaintId ? complaintLink(role, payload.complaintId) : payload.link });
  }
  if (!rows.length) return;
  const inserted = await notificationsRepository.insertNotifications(rows, db);
  const forEmail = inserted.filter((notification) => EMAIL_NOTIFICATION_TYPES.has(notification.type));
  if (forEmail.length) await notificationsRepository.queueEmailDeliveries(forEmail, db);
}

async function admins(db, excludeUserId) {
  const ids = await notificationsRepository.listActiveAdminIds(db);
  return ids.filter((id) => id !== excludeUserId).map((userId) => ({ userId, role: 'admin' }));
}

const student = (complaint) => [{ userId: complaint.studentId, role: 'student' }];
const staffMember = (id) => (id ? [{ userId: id, role: 'staff' }] : []);
const quote = (text) => `"${text.length > 80 ? `${text.slice(0, 77)}…` : text}"`;

/**
 * Notify everyone affected by a complaint event.
 *
 * @param {import('pg').PoolClient} db
 * @param {string} event
 * @param {{
 *   complaint: { id: number, ticketId: string, title: string, studentId: number, priority: string },
 *   actor?: { id: number, fullName: string, role: string },
 *   staffId?: number, staffName?: string, previousStaffId?: number,
 *   note?: string|null, location?: string, studentName?: string, previousPriority?: string,
 *   remark?: { visibility: string, isImportant: boolean }
 * }} ctx
 */
export async function complaintEvent(db, event, ctx) {
  const { complaint, note } = ctx;
  const t = complaint.ticketId;
  const what = quote(complaint.title);
  const base = { complaintId: complaint.id, data: { ticketId: t, event } };
  const withNote = (message) => (note ? `${message} Note: ${note}` : message);

  switch (event) {
    case 'submitted': {
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.submitted',
        title: `Complaint ${t} submitted`,
        message: `We've received your complaint about ${what}. The hostel office will review it shortly.`,
      });
      const variants = {
        emergency: { type: 'complaint.emergency', title: `Emergency: ${complaint.title} (${t})` },
        high: { type: 'complaint.high_priority', title: `High priority: ${complaint.title} (${t})` },
      };
      await send(db, await admins(db), {
        ...base,
        ...(variants[complaint.priority] ?? { type: 'complaint.new', title: `New complaint ${t}` }),
        message: `${ctx.studentName} reported ${what} in ${ctx.location}.`,
      });
      return;
    }
    case 'reviewed':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.reviewed',
        title: `${t} reviewed`,
        message: withNote(`The hostel office has reviewed your complaint about ${what}.`),
      });
      return;
    case 'assigned':
    case 'reassigned':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.assigned',
        title: `Staff assigned to ${t}`,
        message: `${ctx.staffName} from the maintenance team will handle ${what}.`,
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: event === 'reassigned' ? 'complaint.reassigned_to_you' : 'complaint.assigned_to_you',
        title: `New complaint assigned: ${t}`,
        message: withNote(`${what} in ${ctx.location}. Priority: ${PRIORITY_LABELS[complaint.priority]}.`),
        // Details for the assignment email.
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
          type: 'complaint.reassigned_away',
          title: `${t} reassigned`,
          message: `${what} has been reassigned to another staff member and no longer needs your action.`,
        });
      }
      return;
    case 'accepted':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.accepted',
        title: `${t} accepted`,
        message: `${ctx.staffName} has accepted your complaint about ${what}.`,
      });
      return;
    case 'started':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.started',
        title: `Work started on ${t}`,
        message: `${ctx.staffName} has started work on ${what}.`,
      });
      return;
    case 'completed':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.completed',
        title: `Work completed on ${t}`,
        message: `The maintenance team has finished work on ${what}. The hostel office will check it shortly.`,
      });
      await send(db, await admins(db), {
        ...base,
        type: 'complaint.awaiting_review',
        title: `Review needed: ${t}`,
        message: withNote(`${ctx.staffName} marked ${what} as completed.`),
      });
      return;
    case 'resolved':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.resolved',
        title: `${t} resolved`,
        message: `Your complaint about ${what} has been resolved. Please take a moment to rate the service.`,
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.approved',
        title: `${t} approved`,
        message: `The hostel office approved your work on ${what}.`,
      });
      return;
    case 'rework':
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.rework',
        title: `More work needed on ${t}`,
        message: withNote(`The hostel office reviewed ${what} and asked for more work.`),
      });
      return;
    case 'rejected':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.rejected',
        title: `${t} rejected`,
        message: withNote(`Your complaint about ${what} was rejected by the hostel office.`),
      });
      return;
    case 'cancelled':
      await send(db, student(complaint), {
        ...base,
        type: 'complaint.cancelled',
        title: `${t} cancelled`,
        message: withNote(`Your complaint about ${what} was cancelled by the hostel office.`),
      });
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.cancelled',
        title: `${t} cancelled`,
        message: withNote(`${what} was cancelled and no longer needs your action.`),
      });
      return;
    case 'reopened': {
      const byStudent = ctx.actor?.role === 'student';
      await send(db, await admins(db, ctx.actor?.id), {
        ...base,
        type: 'complaint.reopened',
        title: `Reopened: ${t}`,
        message: withNote(`${byStudent ? `${ctx.studentName} reopened` : `${ctx.actor?.fullName} reopened`} ${what}.`),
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
      return;
    }
    case 'priority_changed':
      await send(db, staffMember(ctx.staffId), {
        ...base,
        type: 'complaint.priority_changed',
        title: `Priority changed: ${t}`,
        message: `${what} is now ${PRIORITY_LABELS[complaint.priority]} priority (was ${PRIORITY_LABELS[ctx.previousPriority]}).`,
      });
      return;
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
      return;
    }
    case 'overdue':
      await send(db, await admins(db), {
        ...base,
        type: 'complaint.overdue',
        title: `Overdue: ${t}`,
        message: `${what} (${PRIORITY_LABELS[complaint.priority]} priority) has passed its target resolution time.`,
      });
      return;
    default:
      throw new Error(`Unknown complaint event "${event}"`);
  }
}

// ─── Reading notifications (any signed-in user, own only) ───────────────────

const toDto = (row) => ({
  id: row.id,
  type: row.type,
  title: row.title,
  message: row.message,
  complaintId: row.complaint_id,
  link: row.link,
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
