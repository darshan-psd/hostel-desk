const DEFAULT_CODES = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'VALIDATION_ERROR',
  423: 'LOCKED',
  429: 'TOO_MANY_REQUESTS',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

/**
 * An error whose message is safe to show to API clients.
 * `options` may be a string (shorthand for the error code) or
 * `{ code, details }` where `details` is serialised into the response.
 */
export class ApiError extends Error {
  constructor(statusCode, message, options = {}) {
    super(message);
    const opts = typeof options === 'string' ? { code: options } : options;
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = opts.code ?? DEFAULT_CODES[statusCode] ?? 'ERROR';
    this.details = opts.details;
  }

  static badRequest(message = 'The request could not be processed.', options) {
    return new ApiError(400, message, options);
  }

  static unauthorized(message = 'Please sign in to continue.', options) {
    return new ApiError(401, message, options);
  }

  static forbidden(message = 'You do not have permission to perform this action.', options) {
    return new ApiError(403, message, options);
  }

  static notFound(message = 'The requested resource was not found.', options) {
    return new ApiError(404, message, options);
  }

  static conflict(message = 'This conflicts with existing data.', options) {
    return new ApiError(409, message, options);
  }

  static validation(message = 'Please correct the highlighted fields.', fields = {}) {
    return new ApiError(422, message, { details: { fields } });
  }

  static locked(message, options) {
    return new ApiError(423, message, options);
  }
}
