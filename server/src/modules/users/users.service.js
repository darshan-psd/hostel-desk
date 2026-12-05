import { ApiError } from '../../utils/ApiError.js';
import * as usersRepository from './users.repository.js';
import { toUserProfile } from './users.mapper.js';

export async function getUserProfile(userId, db) {
  const row = await usersRepository.findProfileById(userId, db);
  if (!row) throw ApiError.notFound('User account not found.', 'USER_NOT_FOUND');
  return toUserProfile(row);
}
