import { useContext } from 'react';
import { ToastContext } from '@/context/toast-context.js';

/** @returns {import('@/context/toast-context.js').ToastApi} */
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}
