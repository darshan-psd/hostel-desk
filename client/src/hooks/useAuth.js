import { useContext } from 'react';
import { AuthContext } from '@/context/auth-context.js';

/** @returns {import('@/context/auth-context.js').AuthContextValue} */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
