import { actorFrom } from '../../utils/request.js';
import { sendSuccess } from '../../utils/response.js';
import * as auditService from '../audit/audit.service.js';
import { getAdminDashboard } from '../dashboard/dashboard.service.js';
import { listFeedback } from '../feedback/feedback.service.js';
import { getReport } from '../reports/reports.service.js';
import * as settingsService from '../settings/settings.admin.service.js';

export async function dashboard(_req, res) {
  sendSuccess(res, await getAdminDashboard());
}

export async function reports(req, res) {
  sendSuccess(res, await getReport(req.validated.query));
}

export async function feedback(req, res) {
  const { items, summary, meta } = await listFeedback(req.validated.query);
  sendSuccess(res, { items, summary }, { meta });
}

export async function auditLogs(req, res) {
  const { items, meta } = await auditService.listAuditLogs(req.validated.query);
  sendSuccess(res, items, { meta });
}

export async function auditFilters(_req, res) {
  sendSuccess(res, await auditService.auditFilterOptions());
}

export async function getSettings(_req, res) {
  sendSuccess(res, await settingsService.getSettings());
}

export async function updateSettings(req, res) {
  sendSuccess(res, await settingsService.updateSettings(actorFrom(req), req.body), { message: 'Settings saved.' });
}
