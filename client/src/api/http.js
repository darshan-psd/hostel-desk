import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/**
 * The access token lives only in memory (never localStorage) so injected
 * scripts can't lift it from storage. On reload the session is restored
 * from the httpOnly refresh cookie via /auth/refresh.
 */
let accessToken = null;
let refreshPromise = null;
const sessionExpiredListeners = new Set();

export const tokenStore = {
  get: () => accessToken,
  set: (token) => {
    accessToken = token;
  },
  clear: () => {
    accessToken = null;
  },
};

/** Subscribe to "the session could not be renewed" events. Returns an unsubscribe fn. */
export function onSessionExpired(listener) {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 20_000,
});

/**
 * Exchange the refresh cookie for a new access token. Concurrent callers share
 * one in-flight request, so a burst of 401s triggers a single refresh.
 * @returns {Promise<{ accessToken: string, user: object }>}
 */
export function refreshSession() {
  refreshPromise ??= axios
    .post(`${API_BASE_URL}/auth/refresh`, null, { withCredentials: true, timeout: 15_000 })
    .then((res) => {
      accessToken = res.data.data.accessToken;
      return res.data.data;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

http.interceptors.request.use((config) => {
  if (accessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

const NO_RETRY_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password'];

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;
    const retryable =
      response?.status === 401 &&
      config &&
      !config._retried &&
      !NO_RETRY_PATHS.some((path) => config.url?.startsWith(path));

    if (!retryable) return Promise.reject(error);

    config._retried = true;
    try {
      const { accessToken: fresh } = await refreshSession();
      config.headers.Authorization = `Bearer ${fresh}`;
      return http(config);
    } catch {
      accessToken = null;
      sessionExpiredListeners.forEach((listener) => listener());
      return Promise.reject(error);
    }
  },
);

/** Unwrap the API's `{ success, data }` envelope. */
export const unwrap = (response) => response.data.data;

/** Unwrap a paginated list: `{ items, meta }`. */
export const unwrapList = (response) => ({ items: response.data.data, meta: response.data.meta });

/** Drop empty filter values so they don't reach the query string. */
export function cleanParams(params = {}) {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined));
}

/** Build multipart form data from fields + files (field "images"). */
export function toFormData(fields = {}, files = []) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') form.append(key, String(value));
  }
  files.forEach((file) => form.append('images', file));
  return form;
}
