import { z } from 'zod';
import { optionalText, patchText, requiredText } from '../../utils/validators.js';

/** Icon keys the client knows how to draw (see client CategoryIcon). */
export const CATEGORY_ICONS = [
  'zap', 'droplets', 'wifi', 'armchair', 'sparkles', 'circle-help', 'wrench', 'hammer', 'lightbulb', 'fan',
  'shower-head', 'bed', 'plug', 'trash-2', 'paintbrush', 'shield', 'thermometer', 'key-round', 'door-open', 'bug',
];

export const createCategorySchema = z.object({
  name: requiredText('a category name', 2, 60),
  description: optionalText(300),
  icon: z.enum(CATEGORY_ICONS).default('wrench'),
  isActive: z.boolean().optional().default(true),
});

export const updateCategorySchema = z
  .object({
    name: requiredText('a category name', 2, 60).optional(),
    description: patchText(300),
    icon: z.enum(CATEGORY_ICONS).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const createProblemSchema = z.object({
  title: requiredText('a problem title', 2, 120),
  description: patchText(300),
  isOther: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export const updateProblemSchema = z
  .object({
    title: requiredText('a problem title', 2, 120).optional(),
    description: patchText(300),
    isOther: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const reorderSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1, 'Nothing to reorder').max(200),
});
