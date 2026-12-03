/** Human-readable message from an API/axios error. */
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const apiMessage = error?.response?.data?.error?.message;
  if (apiMessage) return apiMessage;
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Check your connection and try again.';
  if (error?.isAxiosError && !error.response) return 'Unable to reach the server. Check your connection and try again.';
  return fallback;
}

/** `{ field: message }` from a 422 validation error, or `{}`. */
export function getFieldErrors(error) {
  return error?.response?.data?.error?.details?.fields ?? {};
}

export function getErrorCode(error) {
  return error?.response?.data?.error?.code ?? null;
}
