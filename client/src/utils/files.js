const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/**
 * Signed file URLs come back as "/api/files/…". When the API lives on another
 * origin (VITE_API_URL is absolute), point them there instead.
 */
export function fileUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//.test(path) || API_BASE_URL === '/api') return path;
  return path.replace(/^\/api/, API_BASE_URL.replace(/\/$/, ''));
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
