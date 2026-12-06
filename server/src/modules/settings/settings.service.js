import { pool } from '../../config/db.js';
import { DEFAULT_STAFF_SPECIALIZATIONS } from '../../constants/roles.js';

const CACHE_MS = 60_000;
const cache = new Map();

/**
 * Built-in defaults. Every value can be changed by an admin (stored in
 * system_settings); the defaults deliberately leave any enforcement off until
 * the institution approves a policy.
 */
export const DEFAULTS = Object.freeze({
  'complaints.sla_hours': { emergency: 4, high: 24, medium: 72, low: 168 },
  'complaints.max_images': 5,
  // Closure after the fix: verified complaints close after `afterVerifiedDays`,
  // unconfirmed resolved complaints after `afterResolvedDays`.
  'complaints.auto_close': { enabled: true, afterVerifiedDays: 2, afterResolvedDays: 7 },
  // Students can reopen a resolved/verified/closed complaint within this many days of the fix.
  'complaints.reopen_window_days': 30,
  // Complaint-limit monitoring. Monitoring only: nothing is blocked automatically.
  complaint_limits: {
    monitoringEnabled: true,
    period: 'monthly', // daily | weekly | monthly — the default period for the monitoring list
    dailyLimit: null,
    weeklyLimit: null,
    monthlyLimit: 10,
    includeClosed: true,
    countReopened: false,
    hostelRules: [], // [{ hostelId, monthlyLimit?, weeklyLimit?, dailyLimit? }]
    blockRules: [], // [{ blockId, monthlyLimit?, weeklyLimit?, dailyLimit? }]
    // Only an admin can restrict a student, and only after review; nothing is automatic.
    enforcementEnabled: false,
  },
  // Monthly report schedule (institution timezone).
  'reports.schedule': { enabled: true, dayOfMonth: 1, hour: 6, timezone: 'Asia/Kolkata', emailEnabled: true },
  // Which complaint events also send email (in-app notifications are always created).
  'notifications.email_events': {
    submitted: true,
    assigned: true,
    supervisor_assigned: true,
    resolved: true,
    reopened: true,
    escalated: true,
    closed: true,
  },
  // Student lifecycle. Auto-deactivation stays off unless an approved policy enables it.
  student_lifecycle: { graduationAlertDays: 30, autoDeactivateAfterGraduation: false, autoDeactivateGraceDays: 30 },
  'staff.specializations': [...DEFAULT_STAFF_SPECIALIZATIONS],
  // Reports & Analytics: retention of generated PDFs, "needs attention" thresholds,
  // recurring-issue criteria and background job limits.
  'reports.analytics': {
    retentionDays: 365,
    attention: { minResolutionRate: 60, maxOverdue: 5, maxAvgResolutionHours: 72, minSatisfaction: 3 },
    recurring: { minCount: 2, level: 'room' }, // same category reported ≥ minCount times at one room (or block) in the period
    jobTimeoutMinutes: 10,
    maxAttempts: 5,
  },
  // Student bulk import: upload limits, session lifetime, retention and mapping rules.
  'students.import': {
    maxFileMb: 5, // hard ceiling 20
    maxRows: 5000, // hard ceiling 10000
    sessionHours: 24, // unfinished import sessions (and their files) expire after this
    retentionDays: 90, // row-level import data of finished imports is purged after this
    rollNumberIsRegisterNumber: true, // the university uses one identifier: "roll number" = register number
    requireRoom: false, // when true, every imported student must have a room
    graduationMonthDay: '05-31', // a graduation *year* is stored as this date in that year
    hostelAliases: {}, // extra spreadsheet names for hostels: { "Nethaji Hostel": "NGH" }
  },
});

/** Read a system setting (cached for a minute), falling back to the built-in default. */
export async function getSetting(key, db = pool) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const { rows } = await db.query('SELECT value FROM system_settings WHERE key = $1', [key]);
  const value = rows[0]?.value ?? DEFAULTS[key];
  cache.set(key, { value, expires: Date.now() + CACHE_MS });
  return value;
}

/** Object settings merged over their defaults, so new fields always have a value. */
async function getObjectSetting(key) {
  const value = await getSetting(key);
  return { ...DEFAULTS[key], ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) };
}

export function clearSettingsCache() {
  cache.clear();
}

/** Upsert a setting inside the caller's transaction. */
export async function saveSetting(db, key, value, description, actorId) {
  await db.query(
    `INSERT INTO system_settings (key, value, description, updated_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), description, actorId],
  );
}

export async function getSlaHours() {
  return { ...DEFAULTS['complaints.sla_hours'], ...(await getSetting('complaints.sla_hours')) };
}

export async function getMaxComplaintImages() {
  const value = Number(await getSetting('complaints.max_images'));
  return Number.isInteger(value) && value >= 0 && value <= 10 ? value : DEFAULTS['complaints.max_images'];
}

export const getAutoCloseSettings = () => getObjectSetting('complaints.auto_close');
export const getComplaintLimitSettings = () => getObjectSetting('complaint_limits');
export const getReportSchedule = () => getObjectSetting('reports.schedule');
export const getAnalyticsSettings = () => getObjectSetting('reports.analytics');
export const getStudentImportSettings = () => getObjectSetting('students.import');
export const getEmailEvents = () => getObjectSetting('notifications.email_events');
export const getStudentLifecycleSettings = () => getObjectSetting('student_lifecycle');

export async function getReopenWindowDays() {
  const value = Number(await getSetting('complaints.reopen_window_days'));
  return Number.isInteger(value) && value >= 0 ? value : DEFAULTS['complaints.reopen_window_days'];
}

export async function getStaffSpecializations() {
  const value = await getSetting('staff.specializations');
  return Array.isArray(value) && value.length ? value : DEFAULTS['staff.specializations'];
}
