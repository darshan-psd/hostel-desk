import { http, unwrap } from './http.js';

export const authApi = {
  /** @returns {Promise<{ accessToken: string, user: object }>} */
  login: (identifier, password) => http.post('/auth/login', { identifier, password }).then(unwrap),
  logout: () => http.post('/auth/logout'),
  me: () => http.get('/auth/me').then(unwrap),
  changePassword: (currentPassword, newPassword) =>
    http.post('/auth/change-password', { currentPassword, newPassword }).then(unwrap),
  forgotPassword: (identifier) => http.post('/auth/forgot-password', { identifier }).then((res) => res.data),
  resetPassword: (token, newPassword) => http.post('/auth/reset-password', { token, newPassword }).then((res) => res.data),
};
