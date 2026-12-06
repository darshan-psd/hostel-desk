import { consoleApiBase } from '@/constants/roles.js';
import { cleanParams, http, unwrap, unwrapList } from './http.js';

const get = (url, { signal, params } = {}) => http.get(url, { signal, params: cleanParams(params) }).then(unwrap);
const list = (url, params, { signal } = {}) => http.get(url, { params: cleanParams(params), signal }).then(unwrapList);
const post = (url, body) => http.post(url, body).then(unwrap);

/**
 * Complaint console API for the signed-in management role. Admins use
 * /api/admin/…, wardens / estate managers / supervisors the shared
 * /api/manage/…; the server applies each caller's scope and permissions.
 */
export function consoleApi(role) {
  const base = consoleApiBase(role);
  const c = `${base}/complaints`;
  return {
    dashboard: (options) => get('/manage/dashboard', options),
    complaints: {
      list: (params, options) => list(c, params, options),
      lookups: (options) => get(`${c}/lookups`, options),
      get: (id, options) => get(`${c}/${id}`, options),
      review: (id, note) => post(`${c}/${id}/review`, { note }),
      forward: (id, body) => post(`${c}/${id}/forward`, body),
      assign: (id, { staffId, note }) => post(`${c}/${id}/assign`, { staffId, note }),
      priority: (id, { priority, note }) => post(`${c}/${id}/priority`, { priority, note }),
      remark: (id, { body, visibility, isImportant }) => post(`${c}/${id}/remarks`, { body, visibility, isImportant }),
      approve: (id, note) => post(`${c}/${id}/approve`, { note }),
      rework: (id, note) => post(`${c}/${id}/rework`, { note }),
      close: (id, note) => post(`${c}/${id}/close`, { note }),
      escalate: (id, reason) => post(`${c}/${id}/escalate`, { reason }),
      reject: (id, reason) => post(`${c}/${id}/reject`, { reason }),
      cancel: (id, reason) => post(`${c}/${id}/cancel`, { reason }),
      reopen: (id, reason) => post(`${c}/${id}/reopen`, { reason }),
    },
    students: {
      list: (params, options) => list(`${base}/students`, params, options),
      get: (id, options) => get(`${base}/students/${id}`, options),
      summary: (params, options) => get(`${base}/students/summary`, { ...options, params }),
      recommendDeactivation: (id, body) => post(`/manage/students/${id}/recommend-deactivation`, body),
    },
    limits: {
      list: (params, options) => get(`${base}/complaint-limits`, { ...options, params }),
      review: (studentId, body) => post(`${base}/complaint-limits/students/${studentId}/review`, body),
      restrict: (studentId, reason) => post(`/admin/complaint-limits/students/${studentId}/restrict`, { reason }),
      unrestrict: (studentId, reason) => post(`/admin/complaint-limits/students/${studentId}/unrestrict`, { reason }),
      exportCsv: (params) =>
        http.get(`${base}/complaint-limits`, { params: cleanParams({ ...params, format: 'csv' }), responseType: 'blob' }).then((res) => res.data),
    },
    supervisors: (params, options) => get(`${base}/supervisors`, { ...options, params }),
  };
}
