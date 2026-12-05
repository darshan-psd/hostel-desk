import { createContext } from 'react';

/**
 * @typedef {{ title?: string, duration?: number }} ToastOptions
 * @typedef {{
 *   show: (type: 'success'|'error'|'info'|'warning', message: string, options?: ToastOptions) => number,
 *   success: (message: string, options?: ToastOptions) => number,
 *   error: (message: string, options?: ToastOptions) => number,
 *   info: (message: string, options?: ToastOptions) => number,
 *   warning: (message: string, options?: ToastOptions) => number,
 *   dismiss: (id: number) => void,
 * }} ToastApi
 */

/** @type {import('react').Context<ToastApi | null>} */
export const ToastContext = createContext(null);
