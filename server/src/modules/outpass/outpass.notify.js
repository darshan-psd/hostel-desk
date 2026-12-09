import { ROLES } from '../../constants/roles.js';
import { notifyAdmins, notifyUsers } from '../notifications/notifications.service.js';
import { formatInstitutionDateTime } from '../../utils/time.js';
import { LEVELS } from './outpass.constants.js';

/**
 * Outpass notifications use the shared notification tables and email outbox.
 * Everything is written in the caller's transaction; emails go out after
 * commit, so a mail failure never affects an approval.
 */
async function send(db, outpass, recipients, { type, title, message, key = type }) {
  const inserted = [];
  for (const { userId, role } of recipients) {
    const rows = await notifyUsers(db, [{ userId, role }], {
      type,
      title,
      message,
      link: `/${role}/outpasses/${outpass.id}`,
      data: { outpassId: outpass.id, outpassNumber: outpass.outpass_number },
      dedupeKey: `outpass:${outpass.id}:${key}`.slice(0, 120),
    });
    for (const row of rows) {
      await db.query(
        'INSERT INTO outpass_notifications (outpass_id, notification_id, recipient_id, recipient_role, notification_type) VALUES ($1, $2, $3, $4, $5)',
        [outpass.id, row.id, userId, role, type],
      );
      inserted.push(row);
    }
  }
  return inserted;
}

const student = (outpass) => [{ userId: outpass.student_id, role: ROLES.STUDENT }];
const who = (outpass) => `${outpass.snapshot.studentName} (${outpass.snapshot.registerNumber})`;

/** Active wardens who cover the student's hostel or block right now. */
export async function activeWardens(db, outpass) {
  const { rows } = await db.query(
    `SELECT DISTINCT u.id FROM management_hostel_scopes hs
       JOIN management_staff ms ON ms.user_id = hs.user_id AND ms.role = 'warden'
       JOIN users u ON u.id = ms.user_id AND u.is_active AND u.deleted_at IS NULL
      WHERE hs.hostel_id = $1 AND (hs.block_id IS NULL OR hs.block_id = $2) ORDER BY u.id`,
    [outpass.hostel_id, outpass.block_id],
  );
  return rows.map((row) => ({ userId: row.id, role: ROLES.WARDEN }));
}

export function awaitingApproval(db, outpass, level, approverId) {
  const emergency = outpass.request_type === 'EMERGENCY';
  const previous = level.level === 1 || emergency ? '' : ` Approved so far by: ${LEVELS.slice(0, level.level - 1).map((l) => l.label).join(', ')}${outpass.day_type === 'HOLIDAY' ? ' (Dean not required on a holiday)' : ''}.`;
  return send(db, outpass, [{ userId: approverId, role: level.role }], {
    type: 'outpass.awaiting_approval',
    key: `awaiting:${level.level}`,
    title: `${emergency ? 'EMERGENCY: ' : ''}Outpass ${outpass.outpass_number} needs your approval`,
    message: `${who(outpass)} has applied for a ${outpass.snapshot.typeName}, ${formatInstitutionDateTime(outpass.requested_exit_at)} to ${formatInstitutionDateTime(outpass.requested_return_at)}.${previous}`,
  });
}

export function stageApproved(db, outpass, level, next) {
  return send(db, outpass, student(outpass), {
    type: 'outpass.progress',
    key: `progress:${level.level}`,
    title: `${level.label} approved your outpass`,
    message: `Your outpass ${outpass.outpass_number} was approved by your ${level.label} and is now with your ${next.label}.`,
  });
}

export function rejected(db, outpass, level, remarks) {
  return send(db, outpass, student(outpass), {
    type: 'outpass.rejected',
    title: `Outpass ${outpass.outpass_number} was rejected`,
    message: `Your ${level.label} rejected your outpass application. Reason: ${remarks}`,
  });
}

/** The Hostel Warden's final approval: the student may now generate the outpass. Names only the stages that approved. */
export function finallyApproved(db, outpass, approvals) {
  const approvedBy = [...approvals.filter((a) => a.status === 'APPROVED').map((a) => a.approver_role), 'WARDEN'];
  return send(db, outpass, student(outpass), {
    type: 'outpass.approved',
    title: `Outpass ${outpass.outpass_number} approved`,
    message: `Your outpass has been approved by your ${LEVELS.filter((l) => approvedBy.includes(l.key)).map((l) => l.label).join(', ')}. You can now generate and download your official outpass.`,
  });
}

export async function generated(db, outpass, { informWarden }) {
  await send(db, outpass, student(outpass), {
    type: 'outpass.generated',
    title: `Outpass ${outpass.outpass_number} is ready`,
    message: 'Your official outpass has been generated. You can download or print it from the portal.',
  });
  if (informWarden) {
    await send(db, outpass, await activeWardens(db, outpass), {
      type: 'outpass.generated',
      title: `Outpass document generated: ${outpass.snapshot.studentName}`,
      message: `${who(outpass)} generated the official document for outpass ${outpass.outpass_number}.`,
    });
  }
}

export function cancelled(db, outpass, level, approverId) {
  return send(db, outpass, [{ userId: approverId, role: level.role }], {
    type: 'outpass.cancelled',
    title: `Outpass ${outpass.outpass_number} was cancelled`,
    message: `${who(outpass)} cancelled the application. No action is needed.`,
  });
}

export async function revoked(db, outpass, reason) {
  return send(db, outpass, [...student(outpass), ...(await activeWardens(db, outpass))], {
    type: 'outpass.revoked',
    title: `Outpass ${outpass.outpass_number} was revoked`,
    message: `Outpass ${outpass.outpass_number} of ${who(outpass)} is no longer valid. Reason: ${reason}`,
  });
}

/** At most one alert per student and day, however often they try. */
export function missingAssignment(db, student_, problems, day) {
  return notifyAdmins(db, {
    type: 'outpass.missing_assignment',
    title: `Outpass blocked: ${student_.full_name}`,
    message: `${student_.full_name} (${student_.register_number}) could not apply for an outpass. ${problems.map((p) => p.message.replace('Your assigned', 'The assigned').replace('Your department', 'The department').replace(' to you', '')).join(' ')}`,
    link: '/admin/outpass-assignments',
    dedupeKey: `outpass:missing:${student_.student_id}:${day}`,
  });
}
