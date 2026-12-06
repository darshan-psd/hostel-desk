import { downloadBlob } from '@/utils/csv.js';
import { cleanParams, http, unwrap, unwrapList } from './http.js';

const get = (url, { signal, params } = {}) => http.get(url, { signal, params: cleanParams(params) }).then(unwrap);
const list = (url, params, { signal } = {}) => http.get(url, { params: cleanParams(params), signal }).then(unwrapList);
const post = (url, body) => http.post(url, body).then(unwrap);
const put = (url, body) => http.put(url, body).then(unwrap);
const patch = (url, body) => http.patch(url, body).then(unwrap);
const del = (url) => http.delete(url).then(unwrap);
/** Download a file response, using the server's file name when it sends one. */
async function download(url, params, fallback) {
  const res = await http.get(url, { params: cleanParams(params), responseType: 'blob', timeout: 180_000 });
  downloadBlob(res.data, /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '')?.[1] ?? fallback);
}
const imp = '/admin/student-imports';

export const adminApi = {
  listAdmins: (options) => get('/admin/admins', options),
  dashboard: (options) => get('/admin/dashboard', options),

  complaints: {
    list: (params, options) => list('/admin/complaints', params, options),
    lookups: (options) => get('/admin/complaints/lookups', options),
    get: (id, options) => get(`/admin/complaints/${id}`, options),
    review: (id, note) => post(`/admin/complaints/${id}/review`, { note }),
    assign: (id, { staffId, note }) => post(`/admin/complaints/${id}/assign`, { staffId, note }),
    priority: (id, { priority, note }) => post(`/admin/complaints/${id}/priority`, { priority, note }),
    remark: (id, { body, visibility, isImportant }) => post(`/admin/complaints/${id}/remarks`, { body, visibility, isImportant }),
    approve: (id, note) => post(`/admin/complaints/${id}/approve`, { note }),
    rework: (id, note) => post(`/admin/complaints/${id}/rework`, { note }),
    reject: (id, reason) => post(`/admin/complaints/${id}/reject`, { reason }),
    cancel: (id, reason) => post(`/admin/complaints/${id}/cancel`, { reason }),
    reopen: (id, reason) => post(`/admin/complaints/${id}/reopen`, { reason }),
  },

  categories: {
    list: (options) => get('/admin/categories', options),
    create: (body) => post('/admin/categories', body),
    update: (id, body) => patch(`/admin/categories/${id}`, body),
    remove: (id) => del(`/admin/categories/${id}`),
    reorder: (ids) => put('/admin/categories/order', { ids }),
    createProblem: (categoryId, body) => post(`/admin/categories/${categoryId}/problems`, body),
    updateProblem: (id, body) => patch(`/admin/problems/${id}`, body),
    removeProblem: (id) => del(`/admin/problems/${id}`),
    reorderProblems: (categoryId, ids) => put(`/admin/categories/${categoryId}/problems/order`, { ids }),
  },

  staff: {
    list: (params, options) => list('/admin/staff', params, options),
    get: (id, options) => get(`/admin/staff/${id}`, options),
    create: (body) => post('/admin/staff', body),
    update: (id, body) => put(`/admin/staff/${id}`, body),
    setStatus: (id, isActive) => post(`/admin/staff/${id}/status`, { isActive }),
    resetPassword: (id, password) => post(`/admin/staff/${id}/reset-password`, { password }),
  },

  hostels: {
    list: (options) => get('/admin/hostels', options),
    get: (id, options) => get(`/admin/hostels/${id}`, options),
    create: (body) => post('/admin/hostels', body),
    update: (id, body) => put(`/admin/hostels/${id}`, body),
    setStatus: (id, isActive) => post(`/admin/hostels/${id}/status`, { isActive }),
    createBlock: (hostelId, body) => post(`/admin/hostels/${hostelId}/blocks`, body),
    getBlock: (id, options) => get(`/admin/blocks/${id}`, options),
    updateBlock: (id, body) => patch(`/admin/blocks/${id}`, body),
    removeBlock: (id) => del(`/admin/blocks/${id}`),
    createFloor: (blockId, body) => post(`/admin/blocks/${blockId}/floors`, body),
    updateFloor: (id, body) => patch(`/admin/floors/${id}`, body),
    removeFloor: (id) => del(`/admin/floors/${id}`),
  },

  rooms: {
    list: (params, options) => list('/admin/rooms', params, options),
    get: (id, options) => get(`/admin/rooms/${id}`, options),
    create: (body) => post('/admin/rooms', body),
    bulkCreate: (body) => post('/admin/rooms/bulk', body),
    update: (id, body) => patch(`/admin/rooms/${id}`, body),
    assignStudent: (roomId, { studentId, notes }) => post(`/admin/rooms/${roomId}/students`, { studentId, notes }),
    regenerateQr: (roomId) => post(`/admin/rooms/${roomId}/qr/regenerate`),
    setQrStatus: (roomId, status) => post(`/admin/rooms/${roomId}/qr/status`, { status }),
  },

  students: {
    list: (params, options) => list('/admin/students', params, options),
    get: (id, options) => get(`/admin/students/${id}`, options),
    transfer: (id, { roomId, notes }) => post(`/admin/students/${id}/transfer`, { roomId, notes }),
    vacate: (id, notes) => post(`/admin/students/${id}/vacate`, { notes }),
    deactivate: (id, body) => post(`/admin/students/${id}/deactivate`, body),
    reactivate: (id, body) => post(`/admin/students/${id}/reactivate`, body),
    setStatus: (id, body) => post(`/admin/students/${id}/status`, body),
    updateAcademic: (id, body) => patch(`/admin/students/${id}/academic`, body),
    bulkPreview: (filters) => post('/admin/students/bulk-deactivation/preview', filters),
    bulkDeactivate: (body) => post('/admin/students/bulk-deactivation', { ...body, confirm: true }),
    summary: (params, options) => get('/admin/students/summary', { ...options, params }),
    formOptions: (options) => get('/admin/students/form-options', options),
    roomOptions: (params, options) => get('/admin/students/room-options', { ...options, params }),
    create: (body) => post('/admin/students', body),
    update: (id, body) => patch(`/admin/students/${id}`, body),
    getRoster: (id, options) => get(`/admin/students/roster/${id}`, options),
    updateRoster: (id, body) => patch(`/admin/students/roster/${id}`, body),
    setRosterStatus: (id, body) => post(`/admin/students/roster/${id}/status`, body),
    export: (params) => download('/admin/students/export', params, `DSU_Students.${params.format ?? 'csv'}`),
  },

  academicDepartments: {
    list: (options) => get('/admin/academic-departments', options),
    create: (body) => post('/admin/academic-departments', body),
    update: (id, body) => patch(`/admin/academic-departments/${id}`, body),
  },

  /** Student bulk import (deterministic, local column mapping; nothing is written before confirm). */
  imports: {
    template: (withSamples = true) => download(`${imp}/template`, { samples: String(withSamples) }, 'DSU_Student_Import_Template.xlsx'),
    fields: (options) => get(`${imp}/fields`, options),
    settings: (options) => get(`${imp}/settings`, options),
    saveSettings: (body) => put(`${imp}/settings`, body),
    list: (params, options) => list(imp, params, options),
    upload: (file, onUploadProgress) => {
      const form = new FormData();
      form.append('file', file);
      return http.post(imp, form, { timeout: 180_000, onUploadProgress }).then(unwrap);
    },
    get: (id, options) => get(`${imp}/${id}`, options),
    status: (id, options) => get(`${imp}/${id}/status`, options),
    selectSheet: (id, body) => post(`${imp}/${id}/sheet`, body),
    saveMapping: (id, body) => post(`${imp}/${id}/mapping`, body),
    validate: (id) => post(`${imp}/${id}/validate`),
    rows: (id, params, options) => list(`${imp}/${id}/rows`, params, options),
    updateRow: (id, rowId, body) => patch(`${imp}/${id}/rows/${rowId}`, body),
    resetRow: (id, rowId) => post(`${imp}/${id}/rows/${rowId}/reset`),
    confirm: (id, body) => post(`${imp}/${id}/confirm`, { ...body, confirm: true }),
    cancel: (id) => post(`${imp}/${id}/cancel`),
    retry: (id) => post(`${imp}/${id}/retry`),
    rollback: (id, reason) => post(`${imp}/${id}/rollback`, { reason, confirm: true }),
    errorReport: (id) => download(`${imp}/${id}/errors`, {}, 'Import_errors.csv'),
    summaryReport: (id) => download(`${imp}/${id}/summary.csv`, {}, 'Import_summary.csv'),
  },

  deactivationRequests: {
    list: (params, options) => list('/admin/deactivation-requests', params, options),
    decide: (id, { decision, note }) => post(`/admin/deactivation-requests/${id}/decision`, { decision, note }),
  },

  users: {
    list: (params, options) => list('/admin/users', params, options),
    get: (id, options) => get(`/admin/users/${id}`, options),
    create: (body) => post('/admin/users', body),
    update: (id, body) => patch(`/admin/users/${id}`, body),
    setStatus: (id, isActive) => post(`/admin/users/${id}/status`, { isActive }),
    resetPassword: (id, password) => post(`/admin/users/${id}/reset-password`, password ? { password } : {}),
  },

  departments: {
    list: (options) => get('/admin/departments', options),
    create: (body) => post('/admin/departments', body),
    update: (id, body) => patch(`/admin/departments/${id}`, body),
    remove: (id) => del(`/admin/departments/${id}`),
  },

  stateClassifications: {
    list: (options) => get('/admin/state-classifications', options),
    create: (body) => post('/admin/state-classifications', body),
    update: (id, body) => patch(`/admin/state-classifications/${id}`, body),
  },

  monthlyReports: {
    list: (params, options) => list('/admin/monthly-reports', params, options),
    get: (id, options) => get(`/admin/monthly-reports/${id}`, options),
    preview: (params, options) => get('/admin/monthly-reports/preview', { ...options, params }),
    generate: (body) => post('/admin/monthly-reports', body),
    email: (id) => post(`/admin/monthly-reports/${id}/email`),
    retryDelivery: (id, deliveryId) => post(`/admin/monthly-reports/${id}/deliveries/${deliveryId}/retry`),
    /** Downloads through the authenticated client; resolves to { blob, filename }. */
    download: async (id, format) => {
      const res = await http.get(`/admin/monthly-reports/${id}/download`, { params: { format }, responseType: 'blob' });
      const match = /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '');
      return { blob: res.data, filename: match?.[1] ?? `monthly-report-${id}.${format}` };
    },
    recipients: {
      list: (options) => get('/admin/monthly-reports/recipients', options),
      create: (body) => post('/admin/monthly-reports/recipients', body),
      update: (id, body) => patch(`/admin/monthly-reports/recipients/${id}`, body),
      remove: (id) => del(`/admin/monthly-reports/recipients/${id}`),
    },
  },

  emailDeliveries: {
    list: (params, { signal } = {}) =>
      http.get('/admin/email-deliveries', { params: cleanParams(params), signal }).then((res) => ({ ...res.data.data, meta: res.data.meta })),
    retry: (id) => post(`/admin/email-deliveries/${id}/retry`),
    retryFailed: () => post('/admin/email-deliveries/retry-failed'),
  },

  loginAttempts: (params, options) => list('/admin/login-attempts', params, options),

  hostelQrCodes: {
    list: (options) => get('/admin/qr-codes/hostels', options),
    regenerate: (hostelId) => post(`/admin/hostels/${hostelId}/qr/regenerate`),
    setStatus: (hostelId, status) => post(`/admin/hostels/${hostelId}/qr/status`, { status }),
  },

  feedback: (params, { signal } = {}) =>
    http.get('/admin/feedback', { params: cleanParams(params), signal }).then((res) => ({ ...res.data.data, meta: res.data.meta })),
  reports: (params, options) => get('/admin/reports', { ...options, params }),
  auditLogs: (params, options) => list('/admin/audit-logs', params, options),
  auditFilters: (options) => get('/admin/audit-logs/filters', options),
  settings: {
    get: (options) => get('/admin/settings', options),
    update: (body) => put('/admin/settings', body),
  },
};
