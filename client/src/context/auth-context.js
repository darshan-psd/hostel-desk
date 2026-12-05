import { createContext } from 'react';

/**
 * @typedef {'loading' | 'authenticated' | 'guest'} AuthStatus
 * @typedef {{
 *   status: AuthStatus,
 *   user: object | null,
 *   login: (identifier: string, password: string) => Promise<object>,
 *   logout: () => Promise<void>,
 *   refreshUser: () => Promise<object>,
 *   setUser: (user: object) => void,
 *   establishSession: (session: { accessToken: string, user: object }) => object,
 * }} AuthContextValue
 */

/** @type {import('react').Context<AuthContextValue | null>} */
export const AuthContext = createContext(null);
