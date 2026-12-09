import { z } from 'zod';
import { ACADEMIC_ROLES } from '../../constants/roles.js';
import { csvEnum, dateString, emailSchema, mobileSchema, optionalId, optionalText, paginationSchema, requiredText } from '../../utils/validators.js';
import { OUTPASS_STATUSES } from './outpass.constants.js';
import { REPORTS } from './outpass.reports.js';

const id = z.coerce.number().int().positive();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
const localDateTime = (label) =>
  z.string({ error: `Choose the ${label}` }).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, `Choose the ${label}`).refine((v) => {
    const date = new Date(`${v}:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v);
  }, `Choose a valid ${label}`);
const section = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,10}$/, 'Use up to 10 letters, digits or dashes');
const year = z.coerce.number().int().min(1).max(6);

// Multipart forms send everything as text.
export const applicationSchema = z.object({
  typeId: z.coerce.number({ error: 'Choose an outpass type' }).int().positive('Choose an outpass type'),
  reason: requiredText('the reason', 5, 1000),
  destination: requiredText('the destination', 2, 200),
  exitAt: localDateTime('exit date and time'),
  returnAt: localDateTime('return date and time'),
  emergencyContact: z.preprocess((v) => (v === '' ? undefined : v), mobileSchema.optional()),
  requestType: z.enum(['NORMAL', 'EMERGENCY'], { error: 'Choose Normal or Emergency' }).default('NORMAL'),
  emergencyReason: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(1000).optional()),
  declaration: flag.optional(),
  submit: flag.optional(),
  previousOutpassId: z.preprocess((v) => (v === '' ? undefined : v), optionalId),
  removeAttachmentIds: z.string().regex(/^(\d{1,9}(,\d{1,9})*)?$/).optional().transform((v) => (v ? v.split(',').map(Number) : [])),
});

const filters = {
  status: csvEnum(OUTPASS_STATUSES),
  typeId: optionalId, departmentId: optionalId, schoolId: optionalId, hostelId: optionalId, roomId: optionalId, studentId: optionalId,
  mentorId: optionalId, hodId: optionalId, deanId: optionalId, wardenId: optionalId,
  academicYear: year.optional(),
  section: section.optional(),
  room: z.string().trim().max(20).optional(),
  documentStatus: z.enum(['NOT_GENERATED', 'GENERATING', 'GENERATED', 'FAILED']).optional(),
  from: dateString, to: dateString, approvedFrom: dateString, approvedTo: dateString,
  search: z.string().trim().max(100).optional(),
};
export const filterSchema = z.object(filters);
export const listSchema = z.object({
  ...paginationSchema, ...filters,
  view: z.enum(['pending', 'approved', 'valid', 'upcoming', 'rejected', 'generated', 'history', 'forwarded', 'drafts', 'submitted', 'emergency', 'holiday', 'working']).optional(),
  requestType: z.enum(['NORMAL', 'EMERGENCY']).optional(),
  dayType: z.enum(['WORKING_DAY', 'HOLIDAY']).optional(),
  adId: optionalId,
  wardenStatus: z.enum(['PENDING', 'SENT', 'READ', 'ACKNOWLEDGED', 'FAILED', 'UNREAD', 'ANY']).optional(),
});
export const studentsSchema = z.object({
  ...paginationSchema, search: filters.search, departmentId: optionalId, schoolId: optionalId, hostelId: optionalId, academicYear: filters.academicYear, section: filters.section, incomplete: flag.optional(),
});
export const reportParams = z.object({ type: z.enum(Object.keys(REPORTS)) });
export const reportSchema = z.object({ ...filters, format: z.enum(['pdf', 'xlsx', 'csv']).optional() });
export const attachmentParams = z.object({ id, attachmentId: id });

export const approveSchema = z.object({ remarks: optionalText(1000) });
export const rejectSchema = z.object({ remarks: requiredText('the reason for the rejection', 5, 1000) });
export const cancelSchema = z.object({ reason: optionalText(500) });
export const revokeSchema = z.object({ reason: requiredText('the reason', 5, 1000) });
export const reassignSchema = z.object({ role: z.enum([...ACADEMIC_ROLES, 'warden'], { error: 'Choose a stage' }), facultyId: id, reason: requiredText('the reason', 5, 500) });

// ─── Administration ─────────────────────────────────────────────────────────
const schoolCode = z.string({ error: 'Enter a code' }).trim().toUpperCase().regex(/^[A-Z0-9&-]{1,20}$/, 'Use up to 20 letters, digits, & or dashes');
const departmentIds = z.array(id).max(200).optional();
export const schoolSchema = z.object({ name: requiredText('a name', 2, 120), code: schoolCode, departmentIds });
export const schoolPatchSchema = z.object({ name: requiredText('a name', 2, 120).optional(), code: schoolCode.optional(), departmentIds, isActive: z.boolean().optional() });

export const assignmentListSchema = z.object({ ...paginationSchema, search: filters.search, facultyId: optionalId, ended: flag.optional() });
export const assignmentSchema = z.object({
  facultyId: z.coerce.number({ error: 'Choose a person' }).int().positive('Choose a person'),
  departmentId: id.nullish(), academicYear: year.nullish(), section: z.preprocess((v) => (v === '' ? null : v), section.nullish()), schoolId: id.nullish(),
  registerNumber: z.string().trim().toUpperCase().min(1).max(30).nullish(),
  transferPending: z.boolean().default(true),
});
export const assignmentPatchSchema = assignmentSchema.pick({ facultyId: true, transferPending: true });

const hoursOrNull = (min, max) => z.number().int().min(min).max(max).nullable().optional();
const typeFields = {
  name: requiredText('a name', 2, 60), description: optionalText(300), requiresAttachment: z.boolean().optional(), requiresEmergencyContact: z.boolean().optional(),
  maxDurationHours: hoursOrNull(1, 8760), minNoticeHours: hoursOrNull(0, 720), displayOrder: z.number().int().min(0).max(10_000).optional(), isActive: z.boolean().optional(),
};
export const typeSchema = z.object({ ...typeFields, code: z.string({ error: 'Enter a code' }).trim().toUpperCase().regex(/^[A-Z_]{2,30}$/, 'Use 2–30 letters or underscores') });
export const typePatchSchema = z.object({ ...typeFields, name: typeFields.name.optional(), description: z.string().trim().max(300).nullable().optional() });
export const policySchema = z.object({
  maxDurationHours: z.number().int().min(1).max(8760).optional(), minNoticeHours: z.number().int().min(0).max(720).optional(), maxAdvanceDays: z.number().int().min(1).max(365).optional(),
  maxPendingRequests: z.number().int().min(1).max(20).optional(), maxAttachments: z.number().int().min(0).max(10).optional(), notifyWardenOnGeneration: z.boolean().optional(),
  declaration: requiredText('the declaration', 10, 1000).optional(),
  emergencyApproverRoles: z.array(z.enum(['mentor', 'hod', 'ad', 'dean'])).min(1, 'Choose at least one emergency approver').transform((v) => [...new Set(v)]).optional(),
}).strict();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
export const calendarSchema = z.object({
  name: requiredText('the name', 2, 120),
  ruleType: z.enum(['WEEKLY', 'DATE_RANGE']),
  weekday: z.number().int().min(0).max(6).nullish(),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  dayType: z.enum(['HOLIDAY', 'WORKING_DAY']),
  category: z.enum(['WEEKLY_HOLIDAY', 'UNIVERSITY_HOLIDAY', 'SEMESTER_HOLIDAY', 'SPECIAL_WORKING_DAY', 'OTHER']),
  notes: z.string().trim().max(500).nullish(),
  isActive: z.boolean().default(true),
}).strict().superRefine((v, ctx) => {
  if (v.ruleType === 'WEEKLY' && v.weekday == null) ctx.addIssue({ code: 'custom', path: ['weekday'], message: 'Choose a weekday' });
  if (v.ruleType === 'DATE_RANGE') {
    if (!v.startDate) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Choose the first date' });
    else if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The end must not be before the start' });
  }
});
export const calendarListSchema = z.object({
  search: z.string().trim().max(100).optional(), ruleType: z.enum(['WEEKLY', 'DATE_RANGE']).optional(), dayType: z.enum(['HOLIDAY', 'WORKING_DAY']).optional(),
  active: z.enum(['true', 'false']).optional(), from: isoDate.optional(), to: isoDate.optional(),
});
export const calendarMonthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month') });

const scheduleConfig = z.object({
  hour: z.number().int().min(0).max(23).default(8), minute: z.number().int().min(0).max(59).default(0), dayOfWeek: z.number().int().min(1).max(7).optional(),
  dayOfMonth: z.number().int().min(1).max(28, 'Use day 1–28 so every month has it').optional(), month: z.number().int().min(1).max(12).optional(),
}).strict();
export const scheduleSchema = z.object({
  name: requiredText('a name', 2, 120), frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']), config: scheduleConfig.optional(), reportType: z.enum(Object.keys(REPORTS)),
  format: z.enum(['pdf', 'xlsx', 'csv']).optional(), filters: z.object({ departmentId: id.optional(), schoolId: id.optional(), hostelId: id.optional(), typeId: id.optional() }).strict().optional(),
  recipients: z.array(emailSchema).max(50).optional(), enabled: z.boolean().optional(),
});
export const schedulePatchSchema = scheduleSchema.partial();
export const auditSchema = z.object({
  ...paginationSchema, outpassId: optionalId, action: z.string().trim().max(80).optional(), role: z.string().trim().max(20).optional(), from: dateString, to: dateString, search: filters.search,
});

export const previewSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date'),
  requestType: z.enum(['NORMAL', 'EMERGENCY']).default('NORMAL'),
});
