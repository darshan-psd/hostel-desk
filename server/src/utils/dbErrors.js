import { ApiError } from './ApiError.js';

/**
 * Turn a unique-constraint violation into friendly field errors.
 * @param {Error & { code?: string, constraint?: string }} err
 * @param {Record<string, [field: string, message: string]>} constraints  constraint name → field + message
 */
export function rethrowUnique(err, constraints) {
  if (err.code === '23505' && constraints[err.constraint]) {
    const [field, message] = constraints[err.constraint];
    throw ApiError.validation(message, { [field]: message });
  }
  throw err;
}
