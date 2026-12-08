import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`No route matches ${req.method} ${req.originalUrl}.`, 'ROUTE_NOT_FOUND'));
}

/** Map well-known non-ApiError errors (body parser, PostgreSQL) to safe client errors. */
function toApiError(err) {
  if (err instanceof ApiError) return err;

  if (err.type === 'entity.parse.failed') {
    return ApiError.badRequest('The request body is not valid JSON.', 'INVALID_JSON');
  }
  if (err.type === 'entity.too.large') {
    return new ApiError(413, 'The request body is too large.');
  }

  if (err.name === 'MulterError') {
    const messages = {
      LIMIT_FILE_SIZE: `Each file must be ${env.MAX_UPLOAD_MB} MB or smaller`,
      LIMIT_FILE_COUNT: 'Too many files attached',
      LIMIT_UNEXPECTED_FILE: 'Too many files attached',
      LIMIT_PART_COUNT: 'The form has too many parts',
      LIMIT_FIELD_COUNT: 'The form has too many fields',
      LIMIT_FIELD_VALUE: 'One of the form fields is too long',
    };
    const message = messages[err.code] ?? 'The upload could not be processed';
    return ApiError.validation(message, { images: message, attachments: message });
  }

  // PostgreSQL error codes: https://www.postgresql.org/docs/current/errcodes-appendix.html
  const debug = env.isProd ? undefined : { constraint: err.constraint, detail: err.detail };
  switch (err.code) {
    case '23505':
      return ApiError.conflict('A record with these details already exists.', { code: 'DUPLICATE', details: debug });
    case '23503':
      return ApiError.conflict('This change conflicts with related records.', { code: 'RELATION_CONFLICT', details: debug });
    case '23514':
    case '23502':
      return ApiError.badRequest('One or more values are not allowed.', { code: 'CONSTRAINT_VIOLATION', details: debug });
    case '22P02':
    case '22007':
    case '22008':
    case '22003': // number out of range, e.g. an id above the integer limit
    case '22021': // invalid byte sequence, e.g. a NUL character
    case '22P05': // the same inside a JSON value
      return ApiError.badRequest('One or more values have an invalid format.', 'INVALID_INPUT');
    default:
      break;
  }

  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
    return new ApiError(err.status, err.expose ? err.message : 'The request could not be processed.');
  }

  return new ApiError(500, 'Something went wrong on our side. Please try again.');
}

// Express recognises error handlers by their four-argument signature.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  const apiError = toApiError(err);

  if (apiError.statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} →`, err);
  }

  if (res.headersSent) return;

  const body = { success: false, error: { code: apiError.code, message: apiError.message } };
  if (apiError.details !== undefined) body.error.details = apiError.details;
  res.status(apiError.statusCode).json(body);
}
