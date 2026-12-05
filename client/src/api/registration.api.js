import { http, unwrap } from './http.js';

export const registrationApi = {
  resolveQr: (token, { signal } = {}) => http.get(`/registration/qr/${encodeURIComponent(token)}`, { signal }).then(unwrap),
  resolveHostelQr: (token, { signal } = {}) =>
    http.get(`/registration/hostel-qr/${encodeURIComponent(token)}`, { signal }).then(unwrap),
  /** `details` carries the placement: `{ qrToken }` or `{ hostelQrToken, blockCode, roomNumber }`. */
  start: (details) => http.post('/registration/start', details).then(unwrap),
  resend: (verificationId) => http.post('/registration/resend', { verificationId }).then(unwrap),
  /** @returns {Promise<{ accessToken: string, user: object }>} */
  complete: ({ verificationId, code, password }) =>
    http.post('/registration/complete', { verificationId, code, password }).then(unwrap),
};
