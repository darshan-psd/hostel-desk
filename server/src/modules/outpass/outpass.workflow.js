import { pool } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { DONE_STAGE, LEVELS, STATUS_LABELS, levelForKey, levelForRole } from './outpass.constants.js';

/**
 * The approval engine's configuration and pure rules. Day-type detection,
 * workflow selection and next-stage determination live here and nowhere else;
 * `outpass.approvals.js` applies them inside locked transactions.
 */
export const WORKFLOWS = Object.freeze({
  WORKING_DAY: ['MENTOR', 'HOD', 'AD', 'DEAN', 'WARDEN'],
  HOLIDAY: ['MENTOR', 'HOD', 'AD', 'WARDEN'],
  // Authorized emergency approvers (policy) act in parallel; one authorization bypasses the rest.
  EMERGENCY: ['MENTOR', 'HOD', 'AD', 'DEAN', 'WARDEN'],
});
export const DAY_TYPES = Object.freeze({ WORKING_DAY: 'Working day', HOLIDAY: 'Holiday' });

/**
 * Day type of a university date (YYYY-MM-DD, Asia/Kolkata wall date).
 * Active date-range rules override weekly ones; among ranges, the narrowest
 * (then newest) wins. No rule = working day.
 */
export async function dayTypeOf(date, db = pool) {
  const { rows } = await db.query(
    `SELECT id, name, rule_type, category, day_type FROM university_calendar
      WHERE is_active AND deleted_at IS NULL
        AND ((rule_type = 'DATE_RANGE' AND $1::date BETWEEN start_date AND end_date)
          OR (rule_type = 'WEEKLY' AND weekday = EXTRACT(DOW FROM $1::date)))
      ORDER BY rule_type = 'DATE_RANGE' DESC, end_date - start_date NULLS LAST, id DESC LIMIT 1`,
    [date],
  );
  const rule = rows[0];
  return {
    date,
    dayType: rule?.day_type ?? 'WORKING_DAY',
    rule: rule ? { id: rule.id, name: rule.name, ruleType: rule.rule_type, category: rule.category } : { id: null, name: 'Default: working day', ruleType: 'DEFAULT', category: null },
  };
}

/**
 * The stage plan of a new request: one entry per canonical stage it records.
 * `initial` is the stage row's status at submission.
 */
export function buildWorkflow({ requestType, dayType, emergencyRoles }) {
  if (requestType === 'EMERGENCY') {
    const authorized = new Set(emergencyRoles.map((r) => levelForRole(r)?.key).filter(Boolean));
    return {
      key: 'EMERGENCY',
      firstStatus: 'PENDING_EMERGENCY_APPROVAL',
      stages: WORKFLOWS.EMERGENCY.map((key) => ({ key, initial: authorized.has(key) ? 'PENDING' : 'WAITING', emergencyApprover: authorized.has(key) })),
    };
  }
  const route = WORKFLOWS[dayType];
  return {
    key: dayType,
    firstStatus: 'PENDING_MENTOR',
    stages: WORKFLOWS.WORKING_DAY.map((key) => ({ key, initial: !route.includes(key) ? 'SKIPPED_BY_POLICY' : key === route[0] ? 'PENDING' : 'WAITING' })),
  };
}

/** Roles a request needs an assigned, active person for. */
export const requiredRoles = (plan) => plan.stages.filter((s) => s.initial !== 'SKIPPED_BY_POLICY').map((s) => levelForKey(s.key).role);

/** The stage that may act now for `role`, or an error that explains why not. Rows are ordered by level. */
export function assertCanDecide(outpass, rows, role, actorId) {
  const level = levelForRole(role);
  const mine = rows.find((a) => a.approver_role === level?.key);
  if (!level || !mine || mine.approver_id !== actorId) throw ApiError.notFound('Outpass not found.', 'OUTPASS_NOT_FOUND');
  const emergency = outpass.status === 'PENDING_EMERGENCY_APPROVAL';
  if (mine.status !== 'PENDING' || !(emergency || outpass.status === level.pending)) {
    const current = LEVELS.find((l) => l.pending === outpass.status);
    throw ApiError.conflict(
      mine.status === 'WAITING' && current ? `The ${current.label} has not approved this application yet.` : `This application is already "${STATUS_LABELS[outpass.status]}".`,
      'INVALID_TRANSITION',
    );
  }
  if (!emergency && rows.some((a) => a.approval_level < mine.approval_level && !DONE_STAGE.includes(a.status))) {
    throw ApiError.conflict('An earlier approval is missing.', 'INVALID_TRANSITION');
  }
  return { level, mine, emergency };
}

/** The next stage after `mine` that still needs a decision, or null (final). */
export const nextStage = (rows, mine) => rows.find((a) => a.approval_level > mine.approval_level && a.status === 'WAITING') ?? null;
