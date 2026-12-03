import { withTransaction } from '../../config/db.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';
import { clearSettingsCache, getMaxComplaintImages, getSlaHours } from './settings.service.js';

export async function getSettings() {
  return { slaHours: await getSlaHours(), maxImages: await getMaxComplaintImages() };
}

/** Update SLA targets / photo limit. Changes apply to complaints raised afterwards. */
export async function updateSettings(actor, input) {
  const before = await getSettings();
  await withTransaction(async (db) => {
    const save = (key, value, description) =>
      db.query(
        `INSERT INTO system_settings (key, value, description, updated_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [key, JSON.stringify(value), description, actor.id],
      );
    if (input.slaHours) {
      await save('complaints.sla_hours', input.slaHours, 'Target resolution time (hours) per priority. Open complaints past this are overdue.');
    }
    if (input.maxImages !== undefined) {
      await save('complaints.max_images', input.maxImages, 'Maximum number of photos per complaint.');
    }
    const after = { slaHours: input.slaHours ?? before.slaHours, maxImages: input.maxImages ?? before.maxImages };
    const changes = diff(before, after);
    if (changes) await recordAdminAction(db, actor, { action: 'settings.updated', entityType: 'settings', entityLabel: 'System settings', ...changes });
  });
  clearSettingsCache();
  return getSettings();
}
