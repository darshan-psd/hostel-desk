import { withTransaction } from '../../config/db.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';
import {
  clearSettingsCache,
  getAutoCloseSettings,
  getComplaintLimitSettings,
  getEmailEvents,
  getMaxComplaintImages,
  getReopenWindowDays,
  getReportSchedule,
  getSlaHours,
  getStaffSpecializations,
  getStudentLifecycleSettings,
  saveSetting,
} from './settings.service.js';

/**
 * Admin-facing settings. Each input field maps to one system_settings key;
 * fields that are not sent are left unchanged. Object settings are merged with
 * their current value so a partial update never drops other options.
 */
const FIELDS = {
  slaHours: { key: 'complaints.sla_hours', read: getSlaHours, merge: true, description: 'Target resolution time (hours) per priority. Open complaints past this are overdue.' },
  maxImages: { key: 'complaints.max_images', read: getMaxComplaintImages, description: 'Maximum number of photos per complaint.' },
  autoClose: { key: 'complaints.auto_close', read: getAutoCloseSettings, merge: true, description: 'When resolved / verified complaints are closed automatically.' },
  reopenWindowDays: { key: 'complaints.reopen_window_days', read: getReopenWindowDays, description: 'Days after resolution during which a student may reopen a complaint.' },
  complaintLimits: { key: 'complaint_limits', read: getComplaintLimitSettings, merge: true, description: 'Complaint-limit monitoring thresholds and policy.' },
  reportSchedule: { key: 'reports.schedule', read: getReportSchedule, merge: true, description: 'Monthly report generation schedule.' },
  emailEvents: { key: 'notifications.email_events', read: getEmailEvents, merge: true, description: 'Complaint events that also send email.' },
  studentLifecycle: { key: 'student_lifecycle', read: getStudentLifecycleSettings, merge: true, description: 'Graduation alerts and (optional) automatic deactivation policy.' },
  staffSpecializations: { key: 'staff.specializations', read: getStaffSpecializations, description: 'Specializations offered when adding maintenance staff.' },
};

export async function getSettings() {
  const entries = await Promise.all(Object.entries(FIELDS).map(async ([name, field]) => [name, await field.read()]));
  return Object.fromEntries(entries);
}

export async function updateSettings(actor, input) {
  const before = await getSettings();
  const after = { ...before };
  await withTransaction(async (db) => {
    for (const [name, field] of Object.entries(FIELDS)) {
      if (input[name] === undefined) continue;
      const value = field.merge ? { ...before[name], ...input[name] } : input[name];
      after[name] = value;
      await saveSetting(db, field.key, value, field.description, actor.id);
    }
    const changes = diff(before, after);
    if (changes) await recordAdminAction(db, actor, { action: 'settings.updated', entityType: 'settings', entityLabel: 'System settings', ...changes });
  });
  clearSettingsCache();
  return getSettings();
}
