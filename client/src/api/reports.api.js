import { downloadBlob } from '@/utils/csv.js';
import { cleanParams, http, unwrap, unwrapList } from './http.js';

/** Arrays (priority, status) travel as comma-separated values. */
const toParams = (params = {}) =>
  cleanParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? (v.length ? v.join(',') : undefined) : v])));
const get = (url, params, { signal } = {}) => http.get(url, { params: toParams(params), signal }).then(unwrap);
const list = (url, params, { signal } = {}) => http.get(url, { params: toParams(params), signal }).then(unwrapList);
const fileName = (res, fallback) => /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '')?.[1] ?? fallback;

async function download(url, params, fallback) {
  const res = await http.get(url, { params: toParams(params), responseType: 'blob', timeout: 120_000 });
  downloadBlob(res.data, fileName(res, fallback));
}

/** Reports & Analytics API (/api/reports). The server enforces role and scope on every call. */
export const reportsApi = {
  options: (options) => get('/reports/options', {}, options),
  rooms: (floorId, options) => get('/reports/options/rooms', { floorId }, options),
  dashboard: (filters, options) => get('/reports/dashboard', filters, options),
  complaints: (params, options) => http.get('/reports/complaints', { params: toParams(params), signal: options?.signal })
    .then((res) => ({ ...res.data.data, meta: res.data.meta })),
  exportComplaintsCsv: (filters) => download('/reports/complaints/export', filters, 'DSU_Complaint_Report.csv'),
  hostels: (params, options) => get('/reports/hostels', params, options),
  maintenance: (filters, options) => get('/reports/maintenance', filters, options),
  staff: (filters, options) => get('/reports/staff', filters, options),
  feedback: (filters, options) => get('/reports/feedback', filters, options),
  students: (filters, options) => get('/reports/students', filters, options),

  generate: (body) => http.post('/reports/generate', body).then(unwrap),
  history: (params, options) => list('/reports/history', params, options),
  get: (id, options) => get(`/reports/${id}`, {}, options),
  download: (id) => download(`/reports/${id}/download`, {}, `report-${id}.pdf`),
  send: (id, recipients) => http.post(`/reports/${id}/send`, { recipients }).then(unwrap),
  retry: (id) => http.post(`/reports/${id}/retry`).then(unwrap),
  remove: (id) => http.delete(`/reports/${id}`),
  deliveryLogs: (params, options) => list('/reports/delivery-logs', params, options),

  schedules: (options) => get('/reports/schedules', {}, options),
  updateSchedule: (id, body) => http.patch(`/reports/schedules/${id}`, body).then(unwrap),
  runSchedule: (id) => http.post(`/reports/schedules/${id}/run`).then(unwrap),
  previewSchedule: async (id, { download: asFile = false } = {}) => {
    const res = await http.get(`/reports/schedules/${id}/preview`, { params: asFile ? { download: 1 } : {}, responseType: 'blob', timeout: 120_000 });
    if (asFile) return downloadBlob(res.data, fileName(res, 'DSU_Report_PREVIEW.pdf'));
    const url = URL.createObjectURL(res.data);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  testEmail: (body) => http.post('/reports/email/test', body).then(unwrap),
  settings: (options) => get('/reports/settings', {}, options),
  saveSettings: (body) => http.put('/reports/settings', body).then(unwrap),
};
