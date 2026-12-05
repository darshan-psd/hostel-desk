import { cleanParams, http, toFormData, unwrap, unwrapList } from './http.js';

export const studentApi = {
  dashboard: ({ signal } = {}) => http.get('/student/dashboard', { signal }).then(unwrap),
  complaintOptions: ({ signal } = {}) => http.get('/student/complaint-options', { signal }).then(unwrap),
  listComplaints: (params, { signal } = {}) => http.get('/student/complaints', { params: cleanParams(params), signal }).then(unwrapList),
  getComplaint: (id, { signal } = {}) => http.get(`/student/complaints/${id}`, { signal }).then(unwrap),
  track: (ticket) => http.get('/student/complaints/track', { params: { ticket } }).then(unwrap),
  /** Reopen with a reason and optional photos (multipart). The complaint keeps its token. */
  reopen: (id, reason, images = [], onProgress) =>
    http
      .post(`/student/complaints/${id}/reopen`, toFormData({ reason }, images), {
        timeout: 120_000,
        onUploadProgress: (event) => {
          if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
        },
      })
      .then(unwrap),
  /** Confirm that a resolved complaint is fixed (marks it Verified). */
  confirm: (id, comments) => http.post(`/student/complaints/${id}/confirm`, { comments: comments || undefined }).then(unwrap),
  submitFeedback: (id, { rating, comments }) => http.post(`/student/complaints/${id}/feedback`, { rating, comments }).then(unwrap),
  feedbackOverview: ({ signal } = {}) => http.get('/student/feedback', { signal }).then(unwrap),

  /**
   * @param {{ categoryId: number, problemId: number, customProblem?: string, description?: string, priority: string }} fields
   * @param {File[]} images
   * @param {(percent: number) => void} [onProgress]
   */
  createComplaint: (fields, images = [], onProgress) =>
    http
      .post('/student/complaints', toFormData(fields, images), {
        timeout: 120_000,
        onUploadProgress: (event) => {
          if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
        },
      })
      .then(unwrap),

  updateProfile: ({ mobile }) => http.patch('/student/profile', { mobile }).then(unwrap),
  /** `placement`: `{ qrToken }` (room code) or `{ hostelQrToken, blockCode, roomNumber }` (hostel code + chosen room). */
  linkRoom: (placement) => http.post('/student/room/link', placement).then(unwrap),
};
