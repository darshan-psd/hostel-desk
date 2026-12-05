import { cleanParams, http, unwrap } from './http.js';

export const notificationsApi = {
  /** @returns {Promise<{ items: object[], unreadCount: number, meta: object }>} */
  list: (params = {}, { signal } = {}) => http.get('/notifications', { params: cleanParams(params), signal }).then(unwrap),
  unreadCount: () => http.get('/notifications/unread-count').then((res) => res.data.data.unreadCount),
  markRead: (id) => http.post(`/notifications/${id}/read`).then(unwrap),
  markAllRead: () => http.post('/notifications/read-all').then(unwrap),
};
