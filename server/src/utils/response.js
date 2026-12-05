/**
 * Uniform success envelope: { success: true, data, message?, meta? }.
 * Errors use { success: false, error: { code, message, details? } } (see errorHandler).
 */
export function sendSuccess(res, data = null, { status = 200, message, meta } = {}) {
  const body = { success: true, data };
  if (message) body.message = message;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

export function sendCreated(res, data, options = {}) {
  return sendSuccess(res, data, { ...options, status: 201 });
}

export function sendNoContent(res) {
  return res.status(204).end();
}
