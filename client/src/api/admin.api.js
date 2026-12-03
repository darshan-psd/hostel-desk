import { cleanParams, http, unwrap, unwrapList } from './http.js';

const get = (url, { signal, params } = {}) => http.get(url, { signal, params: cleanParams(params) }).then(unwrap);
const list = (url, params, { signal } = {}) => http.get(url, { params: cleanParams(params), signal }).then(unwrapList);
const post = (url, body) => http.post(url, body).then(unwrap);
const put = (url, body) => http.put(url, body).then(unwrap);
const patch = (url, body) => http.patch(url, body).then(unwrap);
const del = (url) => http.delete(url).then(unwrap);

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
  },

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
