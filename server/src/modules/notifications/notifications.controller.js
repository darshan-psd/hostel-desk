import { ApiError } from '../../utils/ApiError.js';
import { sendSuccess } from '../../utils/response.js';
import * as notificationsService from './notifications.service.js';

export async function list(req, res) {
  sendSuccess(res, await notificationsService.listNotifications(req.user.id, req.validated.query));
}

export async function unreadCount(req, res) {
  sendSuccess(res, { unreadCount: await notificationsService.unreadCount(req.user.id) });
}

export async function markAllRead(req, res) {
  sendSuccess(res, { updated: await notificationsService.markAllRead(req.user.id) });
}

export async function markRead(req, res) {
  const found = await notificationsService.markRead(req.user.id, req.validated.params.id);
  if (!found) throw ApiError.notFound('Notification not found.');
  sendSuccess(res, { id: req.validated.params.id, isRead: true });
}
