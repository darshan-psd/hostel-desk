import { cleanParams, http, toFormData, unwrap, unwrapList } from './http.js';

export const staffApi = {
  dashboard: ({ signal } = {}) => http.get('/staff/dashboard', { signal }).then(unwrap),
  listComplaints: (params, { signal } = {}) => http.get('/staff/complaints', { params: cleanParams(params), signal }).then(unwrapList),
  getComplaint: (id, { signal } = {}) => http.get(`/staff/complaints/${id}`, { signal }).then(unwrap),
  accept: (id) => http.post(`/staff/complaints/${id}/accept`).then(unwrap),
  start: (id) => http.post(`/staff/complaints/${id}/start`).then(unwrap),
  addRemark: (id, body) => http.post(`/staff/complaints/${id}/remarks`, { body }).then(unwrap),
  uploadPhotos: (id, files) => http.post(`/staff/complaints/${id}/photos`, toFormData({}, files), { timeout: 120_000 }).then(unwrap),
  complete: (id, { note }, files = []) =>
    http.post(`/staff/complaints/${id}/complete`, toFormData({ note }, files), { timeout: 120_000 }).then(unwrap),
};
