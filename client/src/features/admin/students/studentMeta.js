import { ACCOUNT_STATUS } from '@/constants/complaints.js';

/** Account status in the student directory, including roster entries that have not registered by QR yet. */
export const STUDENT_ACCOUNT_STATUS = Object.freeze({
  ...ACCOUNT_STATUS,
  awaiting_registration: { label: 'Awaiting registration', tone: 'amber' },
});

export const STUDENT_SOURCE = Object.freeze({
  qr: { label: 'QR registration', tone: 'blue' },
  excel: { label: 'Excel import', tone: 'teal' },
  manual: { label: 'Manual', tone: 'violet' },
  roster: { label: 'College roster', tone: 'gray' },
});

export const IMPORT_STATUS = Object.freeze({
  uploaded: { label: 'Uploaded', tone: 'gray' },
  mapping_required: { label: 'Mapping required', tone: 'amber' },
  validating: { label: 'Validating', tone: 'blue' },
  ready: { label: 'Ready to import', tone: 'brand' },
  processing: { label: 'Importing…', tone: 'blue' },
  completed: { label: 'Completed', tone: 'green' },
  completed_with_errors: { label: 'Completed with errors', tone: 'orange' },
  failed: { label: 'Failed', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
  expired: { label: 'Expired', tone: 'gray' },
  rolled_back: { label: 'Rolled back', tone: 'slate' },
});

export const ROW_STATUS = Object.freeze({
  pending: { label: 'Pending', tone: 'gray' },
  ready: { label: 'Ready', tone: 'green' },
  warning: { label: 'Warning', tone: 'amber' },
  invalid: { label: 'Invalid', tone: 'red' },
  duplicate: { label: 'Duplicate in file', tone: 'orange' },
  existing: { label: 'Already exists', tone: 'slate' },
  update: { label: 'Will update', tone: 'violet' },
  conflict: { label: 'Conflict', tone: 'red' },
  excluded: { label: 'Excluded', tone: 'gray' },
  imported: { label: 'Imported', tone: 'emerald' },
  updated: { label: 'Updated', tone: 'violet' },
  skipped: { label: 'Skipped', tone: 'slate' },
  failed: { label: 'Failed', tone: 'red' },
});

export const STUDENT_REPORT_TYPES = [
  { value: 'students', label: 'Complete student report' },
  { value: 'room_allocation', label: 'Room allocation report' },
  { value: 'occupancy', label: 'Hostel occupancy report' },
  { value: 'hostel_summary', label: 'Hostel-wise student report' },
  { value: 'department_summary', label: 'Department-wise student report' },
  { value: 'registrations', label: 'Student registration report' },
  { value: 'imports', label: 'Bulk import report' },
  { value: 'complaints', label: 'Student complaint report' },
];

export const roomLabel = (room) => (room ? `${room.hostel.code} · ${room.block.name} · ${room.roomNumber}` : '');
export const statusOptions = (map) => Object.entries(map).map(([value, meta]) => ({ value, label: meta.label }));
