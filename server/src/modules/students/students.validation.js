import { z } from 'zod';
import { mobileSchema } from '../../utils/validators.js';
import { placementFields, requirePlacement } from '../registration/registration.validation.js';

export const updateProfileSchema = z.object({ mobile: mobileSchema });

export const linkRoomSchema = z.object(placementFields).superRefine(requirePlacement);
