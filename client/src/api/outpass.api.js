import { downloadBlob } from '@/utils/csv.js';
import { getErrorCode } from '@/utils/errors.js';
import { cleanParams, http, unwrap, unwrapList } from './http.js';

const get = (url, { signal, params } = {}) => http.get(url, { signal, params: cleanParams(params) }).then(unwrap);
const list = (url, params, { signal } = {}) => http.get(url, { params: cleanParams(params), signal }).then(unwrapList);
/** Changes return `{ data, message }`: the server words the outcome (e.g. who was notified). */
const send = (method, url, body) => http.request({ method, url, data: body }).then((res) => ({ data: res.data.data, message: res.data.message }));

/** A file response. Errors arrive as a blob too, so turn them back into the usual JSON error. */
async function fetchFile(url, params, fallback) {
  try {
    const res = await http.get(url, { params: cleanParams(params), responseType: 'blob', timeout: 180_000 });
    const header = res.headers['content-disposition'] ?? '';
    const encoded = /filename\*=UTF-8''([^;]+)/.exec(header)?.[1];
    return { blob: res.data, name: encoded ? decodeURIComponent(encoded) : (/filename="([^"]+)"/.exec(header)?.[1] ?? fallback) };
  } catch (err) {
    if (err.response?.data instanceof Blob) {
      try {
        err.response.data = JSON.parse(await err.response.data.text());
      } catch {
        // Not JSON: the generic message is used.
      }
    }
    throw err;
  }
}
const save = async (file) => {
  const { blob, name } = await file;
  downloadBlob(blob, name);
};

/** Multipart body of an application. Files go in the field "attachments". */
export function applicationForm(values, files = []) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== null) form.append(key, String(value));
  files.forEach((file) => form.append('attachments', file));
  return form;
}

/** Lists, dashboards and reports of one role's portal. The server limits each to what that role may see. */
function portal(role) {
  const student = role === 'student';
  const root = student ? '/outpasses' : `/${role}`;
  const base = student ? '/outpasses' : `/${role}/outpasses`;
  return {
    dashboard: (options) => get(role === 'admin' ? `${base}/dashboard` : `${root}/dashboard`, options),
    list: (params, options) => list(student ? '/outpasses/my' : base, params, options),
    get: (id, options) => get(`${base}/${id}`, options),
    students: (params, options) => list(`${base}/students`, params, options),
    filters: (options) => get(`${base}/filters`, options),
    analytics: (params, options) => get(`${base}/analytics`, { ...options, params }),
    reports: (options) => get(`${base}/reports`, options),
    report: (type, params, options) => get(`${base}/reports/${type}`, { ...options, params }),
    exportReport: (type, format, params) => save(fetchFile(`${base}/reports/${type}`, { ...params, format }, `${type}.${format}`)),
    approve: (id, remarks) => send('patch', `${base}/${id}/approve`, remarks ? { remarks } : {}),
    reject: (id, remarks) => send('patch', `${base}/${id}/reject`, { remarks }),
  };
}
const portals = Object.fromEntries(['student', 'mentor', 'hod', 'ad', 'dean', 'warden', 'admin'].map((role) => [role, portal(role)]));
export const outpassApiFor = (role) => portals[role];

/** The official document. If its stored file was lost, the student's copy is rebuilt from the approved record. */
async function officialDocument(outpass, canRebuild) {
  const load = () => fetchFile(`/outpasses/${outpass.id}/download`, {}, `${outpass.outpassNumber}.pdf`);
  try {
    return await load();
  } catch (err) {
    if (!canRebuild || getErrorCode(err) !== 'DOCUMENT_MISSING') throw err;
    await send('post', `/outpasses/${outpass.id}/generate`);
    return load();
  }
}

export const outpassApi = {
  options: (options) => get('/outpasses/options', options),
  /** Creates an application, or updates the draft `id`. */
  save: (id, values, files) => send(id ? 'patch' : 'post', id ? `/outpasses/${id}` : '/outpasses', applicationForm(values, files)),
  deleteDraft: (id) => send('delete', `/outpasses/${id}`),
  cancel: (id, reason) => send('patch', `/outpasses/${id}/cancel`, reason ? { reason } : {}),
  generate: (id) => send('post', `/outpasses/${id}/generate`),
  document: officialDocument,
  download: (outpass, canRebuild) => save(officialDocument(outpass, canRebuild)),
  attachment: (id, file) => save(fetchFile(`/outpasses/${id}/attachments/${file.id}`, {}, file.name)),
};

export const wardenNoticeApi = {
  list: (params, options) => list('/warden/notifications', params, options),
  markRead: (id) => send('patch', `/warden/notifications/${id}/read`),
  acknowledge: (id) => send('patch', `/warden/notifications/${id}/acknowledge`),
};

export const deanApi = { departments: (options) => get('/dean/departments', options) };

const crud = (url) => ({
  create: (body) => send('post', url, body),
  update: (id, body) => send('patch', `${url}/${id}`, body),
  remove: (id) => send('delete', `${url}/${id}`),
});
export const outpassAdminApi = {
  reassign: (id, body) => send('post', `/admin/outpasses/${id}/reassign`, body),
  revoke: (id, reason) => send('patch', `/admin/outpasses/${id}/revoke`, { reason }),
  faculty: (options) => get('/admin/outpass-faculty', options),
  audit: (params, options) => list('/admin/outpasses/audit-logs', params, options),
  schools: { list: (options) => get('/admin/schools', options), ...crud('/admin/schools') },
  assignments: Object.fromEntries(['mentor', 'hod', 'ad', 'dean'].map((role) => {
    const url = `/admin/${role}-assignments`;
    return [role, { list: (params, options) => list(url, params, options), ...crud(url) }];
  })),
  types: { list: (options) => get('/admin/outpass-types', options), ...crud('/admin/outpass-types') },
  calendar: {
    list: (params, options) => get('/admin/calendar', { ...options, params }),
    month: (month, options) => get('/admin/calendar/month', { ...options, params: { month } }),
    create: (body) => send('post', '/admin/calendar', body),
    update: (id, body) => send('put', `/admin/calendar/${id}`, body),
    remove: (id) => send('delete', `/admin/calendar/${id}`),
  },
  policy: { get: (options) => get('/admin/outpass-policy', options), save: (body) => send('patch', '/admin/outpass-policy', body) },
  schedules: { list: (options) => get('/admin/outpasses/report-schedules', options), ...crud('/admin/outpasses/report-schedules') },
  retryDelivery: (id) => send('post', `/admin/outpasses/report-deliveries/${id}/retry`),
};

/** Day type and approval route a departure date would get (student form). */
export const workflowPreview = (date, requestType, options) => get('/outpasses/workflow-preview', { ...options, params: { date, requestType } });
