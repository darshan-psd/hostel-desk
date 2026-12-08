import { z } from 'zod';
import { COMPLAINT_STATUSES, FILTER_GROUPS, PRIORITIES, REMARK_VISIBILITY, TICKET_PATTERN } from '../../constants/complaints.js';
import {
  booleanString,
  csvEnum,
  dateString,
  optionalId,
  optionalText,
  paginationSchema,
  requiredText,
} from '../../utils/validators.js';
import { LIST_SORTS } from './complaints.query.js';

const optionalMultipartText = (max, message) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((value) => (value ? value : null));

/** Multipart fields arrive as strings, hence the coercion. */
export const createComplaintSchema = z.object({
  categoryId: z.coerce.number({ error: 'Choose a category' }).int().positive('Choose a category'),
  problemId: z.coerce.number({ error: 'Choose the problem' }).int().positive('Choose the problem'),
  customProblem: optionalMultipartText(200, 'Keep this under 200 characters'),
  description: optionalMultipartText(2000, 'Keep the description under 2000 characters'),
  priority: z.enum(PRIORITIES, { error: 'Choose a priority' }),
  stateClassificationId: z
    .union([z.coerce.number().int().positive(), z.literal('')])
    .optional()
    .transform((value) => (value ? value : null)),
});

export const complaintParamsSchema = z.object({
  id: z.coerce.number({ error: 'Invalid complaint' }).int().positive('Invalid complaint'),
});

export const listComplaintsSchema = z.object({
  ...paginationSchema,
  search: z.string().trim().max(100).optional(),
  status: csvEnum(COMPLAINT_STATUSES),
  group: z.enum(Object.keys(FILTER_GROUPS)).optional(),
  priority: csvEnum(PRIORITIES),
  categoryId: optionalId,
  problemId: optionalId,
  staffId: optionalId,
  hostelId: optionalId,
  blockId: optionalId,
  floorId: optionalId,
  roomId: optionalId,
  workedById: optionalId,
  from: dateString,
  to: dateString,
  overdue: booleanString,
  unassigned: booleanString,
  departmentId: optionalId,
  supervisorId: optionalId,
  stateClassificationId: optionalId,
  escalated: booleanString,
  reopened: booleanString,
  noSupervisor: booleanString,
  maintenanceOnly: booleanString,
  departmentKind: csvEnum(['maintenance', 'food', 'laundry', 'housekeeping', 'it', 'security', 'general']),
  sort: z.enum(LIST_SORTS).optional(),
});

export const staffListSchema = listComplaintsSchema.extend({
  view: z.enum(['assigned', 'in_progress', 'active', 'completed']).optional(),
});

export const trackSchema = z.object({
  ticket: z
    .string({ error: 'Enter a ticket ID' })
    .trim()
    .regex(TICKET_PATTERN, 'Enter a complaint token like HHD-2026-000001'),
});

export const noteSchema = z.object({ note: optionalText(1000) });
export const confirmSchema = z.object({ comments: optionalText(1000) });
export const forwardSchema = z
  .object({
    departmentId: optionalId,
    supervisorId: optionalId,
    note: optionalText(1000),
  })
  .refine((value) => value.departmentId || value.supervisorId, { message: 'Choose a department or a supervisor', path: ['departmentId'] });
/** Multipart-friendly reason (reopen may carry photos). */
export const reopenSchema = z.object({
  reason: z
    .string({ error: 'Enter a reason' })
    .trim()
    .min(5, 'Reason must be at least 5 characters')
    .max(1000, 'Keep the reason under 1000 characters'),
});
export const reasonSchema = z.object({ reason: requiredText('a reason', 5, 1000) });
export const reworkSchema = z.object({ note: requiredText('what needs to be redone', 5, 1000) });

export const assignSchema = z.object({
  staffId: z.coerce.number({ error: 'Choose a staff member' }).int().positive('Choose a staff member'),
  note: optionalText(1000),
});

export const prioritySchema = z.object({
  priority: z.enum(PRIORITIES, { error: 'Choose a priority' }),
  note: optionalText(500),
});

export const adminRemarkSchema = z.object({
  body: requiredText('a remark', 1, 2000),
  visibility: z.enum(REMARK_VISIBILITY).default('all'),
  isImportant: z.boolean().optional().default(false),
});

export const staffRemarkSchema = z.object({ body: requiredText('a remark', 1, 2000) });

export const completeSchema = z.object({ note: optionalMultipartText(2000, 'Keep the note under 2000 characters') });

export const feedbackSchema = z.object({
  rating: z.coerce
    .number({ error: 'Choose a rating' })
    .int('Choose a rating from 1 to 5')
    .min(1, 'Choose a rating from 1 to 5')
    .max(5, 'Choose a rating from 1 to 5'),
  comments: optionalText(1000),
});
