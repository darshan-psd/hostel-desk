import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { idParamSchema } from '../../utils/validators.js';
import * as controller from './categories.admin.controller.js';
import {
  createCategorySchema,
  createProblemSchema,
  reorderSchema,
  updateCategorySchema,
  updateProblemSchema,
} from './categories.validation.js';

// Mounted at /api/admin (paths /categories… and /problems…).
const router = Router();
const byId = validate({ params: idParamSchema });

router.get('/categories', controller.list);
router.post('/categories', validate({ body: createCategorySchema }), controller.createCategory);
router.put('/categories/order', validate({ body: reorderSchema }), controller.reorderCategories);
router.patch('/categories/:id', byId, validate({ body: updateCategorySchema }), controller.updateCategory);
router.delete('/categories/:id', byId, controller.deleteCategory);
router.post('/categories/:id/problems', byId, validate({ body: createProblemSchema }), controller.createProblem);
router.put('/categories/:id/problems/order', byId, validate({ body: reorderSchema }), controller.reorderProblems);
router.patch('/problems/:id', byId, validate({ body: updateProblemSchema }), controller.updateProblem);
router.delete('/problems/:id', byId, controller.deleteProblem);

export default router;
