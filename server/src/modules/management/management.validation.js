import { z } from 'zod';
import { ROLES } from '../../constants/roles.js';
import { ACADEMIC_STATUSES } from '../students/students.lifecycle.service.js';
import {
  booleanString,
  dateString,
  emailSchema,
  mobileSchema,
  optionalId,
  optionalText,
  paginationSchema,
  passwordSchema,
  patchText,
  requiredText,
} from '../../utils/validators.js';

const MANAGED = [ROLES.ADMIN, ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR];
const id = z.coerce.number().int().positive();
const employeeCode = z
  .string({ error: 'Enter an employee ID' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,30}$/, 'Use 3–30 letters, digits or dashes');
const hostelScopes = z
  .array(z.object({ hostelId: id, blockId: id.nullable().optional() }))
  .max(50, 'At most 50 hostel scopes');
const departmentIds = z.array(id).max(30, 'At most 30 departments');
const reason = requiredText('a reason', 5, 1000);
const dateOrNull = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .nullable()
  .optional();

// ─── Management users ──────────────────────────────────────────────────────
export const listUsersSchema = z.object({
  ...paginationSchema,
  role: z.enum(MANAGED).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  hostelId: optionalId,
  departmentId: optionalId,
});

export const createUserSchema = z.object({
  role: z.enum(MANAGED, { error: 'Choose a role' }),
  fullName: requiredText('the full name', 2, 120),
  email: emailSchema,
  mobile: mobileSchema.optional().nullable(),
  employeeCode,
  designation: optionalText(120),
  password: passwordSchema.optional(),
  hostelScopes: hostelScopes.optional().default([]),
  departmentIds: departmentIds.optional().default([]),
});

export const updateUserSchema = z
  .object({
    fullName: requiredText('the full name', 2, 120).optional(),
    email: emailSchema.optional(),
    mobile: mobileSchema.nullable().optional(),
    employeeCode: employeeCode.optional(),
    designation: patchText(120),
    hostelScopes: hostelScopes.optional(),
    departmentIds: departmentIds.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Nothing to update');

export const userStatusSchema = z.object({ isActive: z.boolean({ error: 'Choose active or inactive' }) });
export const resetPasswordSchema = z.object({ password: passwordSchema.optional() });
export const supervisorsQuerySchema = z.object({ departmentId: optionalId });

// ─── Departments & state classifications ───────────────────────────────────
const DEPARTMENT_KINDS = ['maintenance', 'food', 'laundry', 'housekeeping', 'it', 'security', 'general'];
const code = z
  .string({ error: 'Enter a code' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{2,20}$/, 'Use 2–20 letters, digits, dashes or underscores');

export const createDepartmentSchema = z.object({
  name: requiredText('a name', 2, 80),
  code,
  kind: z.enum(DEPARTMENT_KINDS).default('maintenance'),
  isMaintenance: z.boolean().default(true),
  description: optionalText(500),
  defaultSupervisorId: id.nullable().optional(),
  isActive: z.boolean().default(true),
});

export const updateDepartmentSchema = z.object({
  name: requiredText('a name', 2, 80).optional(),
  code: code.optional(),
  kind: z.enum(DEPARTMENT_KINDS).optional(),
  isMaintenance: z.boolean().optional(),
  description: patchText(500),
  defaultSupervisorId: id.nullable().optional(),
  isActive: z.boolean().optional(),
});

export const createStateSchema = z.object({
  code: z
    .string({ error: 'Enter a code' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,5}$/, 'Use 2–5 letters, e.g. TN'),
  name: requiredText('a name', 2, 80),
  description: optionalText(300),
  isActive: z.boolean().default(true),
});

export const updateStateSchema = z.object({
  code: createStateSchema.shape.code.optional(),
  name: requiredText('a name', 2, 80).optional(),
  description: patchText(300),
  isActive: z.boolean().optional(),
  displayOrder: z.coerce.number().int().min(0).max(10000).optional(),
});

// ─── Student lifecycle ─────────────────────────────────────────────────────
export const deactivateSchema = z.object({
  reason,
  academicStatus: z.enum(ACADEMIC_STATUSES).optional(),
});
export const reactivateSchema = z.object({ reason, academicStatus: z.enum(ACADEMIC_STATUSES).optional() });
export const accountStatusSchema = z.object({ status: z.enum(['active', 'inactive', 'suspended', 'deactivated']), reason });
export const academicSchema = z
  .object({
    course: patchText(120),
    department: requiredText('a department', 2, 120).optional(),
    academicYear: z.coerce.number().int().min(1).max(6).optional(),
    admissionYear: z.coerce.number().int().min(2000).max(2100).nullable().optional(),
    expectedGraduationDate: dateOrNull,
    actualGraduationDate: dateOrNull,
    academicStatus: z.enum(ACADEMIC_STATUSES).optional(),
    reason: optionalText(1000),
  })
  .refine((value) => Object.entries(value).some(([key, v]) => key !== 'reason' && v !== undefined), 'Nothing to update');

const bulkFilter = {
  studentIds: z.array(id).max(500, 'At most 500 students at a time').optional(),
  graduationBefore: dateString,
  admissionYear: z.coerce.number().int().min(2000).max(2100).optional(),
  academicYear: z.coerce.number().int().min(1).max(6).optional(),
  academicStatusFilter: z.enum(ACADEMIC_STATUSES).optional(),
  hostelId: optionalId,
};
export const bulkPreviewSchema = z.object(bulkFilter);
export const bulkDeactivateSchema = z.object({
  studentIds: z.array(id).min(1, 'Select at least one student').max(500, 'At most 500 students at a time'),
  reason,
  academicStatus: z.enum(ACADEMIC_STATUSES).optional(),
  confirm: z.literal(true, { error: 'Confirm the bulk deactivation' }),
});
export const recommendSchema = z.object({ reason, academicStatus: z.enum(ACADEMIC_STATUSES).optional() });
export const requestsQuerySchema = z.object({ ...paginationSchema, status: z.enum(['pending', 'approved', 'rejected', 'all']).optional() });
export const decideRequestSchema = z.object({ decision: z.enum(['approve', 'reject']), note: optionalText(1000) });

export const listStudentsSchema = z.object({
  ...paginationSchema,
  search: z.string().trim().max(100).optional(),
  hostelId: optionalId,
  blockId: optionalId,
  floorId: optionalId,
  roomId: optionalId,
  roomStatus: z.enum(['assigned', 'unassigned']).optional(),
  accountStatus: z.enum(['active', 'inactive', 'suspended', 'deactivated', 'awaiting_registration']).optional(),
  academicStatus: z.enum(ACADEMIC_STATUSES).optional(),
  admissionYear: z.coerce.number().int().min(2000).max(2100).optional(),
  restricted: booleanString,
  lifecycle: z.enum(['graduating']).optional(),
  // Student management additions.
  registration: z.enum(['registered', 'pending', 'all']).optional(),
  department: z.string().trim().max(80).optional(),
  academicYear: z.coerce.number().int().min(1).max(6).optional(),
  batch: z.string().trim().max(40).optional(),
  source: z.enum(['qr', 'manual', 'excel', 'roster']).optional(),
  sort: z.enum(['name', 'register', 'department', 'year', 'hostel', 'room', 'created', 'lastLogin', 'complaints', 'graduation']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
});

// ─── Complaint-limit monitoring ────────────────────────────────────────────
export const limitsQuerySchema = z.object({
  period: z.enum(['daily', 'weekly', 'monthly', 'custom']).optional(),
  from: dateString,
  to: dateString,
  hostelId: optionalId,
  blockId: optionalId,
  categoryId: optionalId,
  search: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'normal', 'near_limit', 'at_limit', 'exceeded']).optional(),
  sort: z.enum(['count_desc', 'count_asc', 'excess', 'name', 'latest']).optional(),
  ...paginationSchema,
  format: z.enum(['json', 'csv']).optional(),
});
export const limitReviewSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  count: z.coerce.number().int().min(0),
  limit: z.coerce.number({ error: 'Enter the limit' }).int().min(1),
  status: z.enum(['reviewed', 'no_action', 'follow_up', 'genuine_issue'], { error: 'Choose a review outcome' }),
  notes: optionalText(1000),
});
export const restrictionSchema = z.object({ reason });

// ─── Email outbox ──────────────────────────────────────────────────────────
export const emailDeliveriesSchema = z.object({
  ...paginationSchema,
  status: z.enum(['pending', 'sent', 'failed', 'skipped']).optional(),
  type: z.string().trim().max(60).optional(),
  search: z.string().trim().max(100).optional(),
  from: dateString,
  to: dateString,
});

export const loginAttemptsSchema = z.object({
  ...paginationSchema,
  success: booleanString,
  search: z.string().trim().max(100).optional(),
  from: dateString,
  to: dateString,
});
