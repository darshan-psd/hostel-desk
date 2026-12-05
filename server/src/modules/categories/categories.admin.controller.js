import { actorFrom } from '../../utils/request.js';
import { sendSuccess } from '../../utils/response.js';
import * as service from './categories.admin.service.js';

const respondWithCatalogue = async (res, message, status = 200) =>
  sendSuccess(res, await service.listCatalogue(), { message, status });

export async function list(_req, res) {
  sendSuccess(res, await service.listCatalogue());
}

export async function createCategory(req, res) {
  await service.createCategory(actorFrom(req), req.body);
  await respondWithCatalogue(res, `Category "${req.body.name}" created.`, 201);
}

export async function updateCategory(req, res) {
  await service.updateCategory(actorFrom(req), req.validated.params.id, req.body);
  await respondWithCatalogue(res, 'Category updated.');
}

export async function deleteCategory(req, res) {
  await service.deleteCategory(actorFrom(req), req.validated.params.id);
  await respondWithCatalogue(res, 'Category deleted.');
}

export async function reorderCategories(req, res) {
  await service.reorderCategories(actorFrom(req), req.body.ids);
  await respondWithCatalogue(res, 'Order saved.');
}

export async function createProblem(req, res) {
  await service.createProblem(actorFrom(req), req.validated.params.id, req.body);
  await respondWithCatalogue(res, `Problem "${req.body.title}" added.`, 201);
}

export async function updateProblem(req, res) {
  await service.updateProblem(actorFrom(req), req.validated.params.id, req.body);
  await respondWithCatalogue(res, 'Problem updated.');
}

export async function deleteProblem(req, res) {
  await service.deleteProblem(actorFrom(req), req.validated.params.id);
  await respondWithCatalogue(res, 'Problem deleted.');
}

export async function reorderProblems(req, res) {
  await service.reorderProblems(actorFrom(req), req.validated.params.id, req.body.ids);
  await respondWithCatalogue(res, 'Order saved.');
}
