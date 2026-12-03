import { env } from '../../config/env.js';
import { getRequestMeta } from '../../utils/request.js';
import { sendNoContent, sendSuccess } from '../../utils/response.js';
import { getUserProfile } from '../users/users.service.js';
import * as authService from './auth.service.js';

export const REFRESH_COOKIE = 'hmd_rt';

const cookieOptions = () => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  // The refresh token is only ever sent to the auth endpoints.
  path: '/api/auth',
});

export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(REFRESH_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
}

export async function login(req, res) {
  const result = await authService.login(req.body, getRequestMeta(req));
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user }, { message: 'Signed in successfully.' });
}

export async function refresh(req, res) {
  try {
    const result = await authService.refresh(req.cookies?.[REFRESH_COOKIE], getRequestMeta(req));
    if (result.refreshToken) setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    sendSuccess(res, { accessToken: result.accessToken, user: result.user });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
}

export async function logout(req, res) {
  await authService.logout(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  sendNoContent(res);
}

export async function me(req, res) {
  sendSuccess(res, await getUserProfile(req.user.id));
}

export async function changePassword(req, res) {
  const user = await authService.changePassword(req.user, req.body);
  sendSuccess(res, user, { message: 'Your password has been updated.' });
}

export async function forgotPassword(req, res) {
  await authService.requestPasswordReset(req.body, getRequestMeta(req));
  sendSuccess(res, null, {
    message: 'If an account matches those details, a password reset link has been sent to its registered email.',
  });
}

export async function resetPassword(req, res) {
  await authService.resetPassword(req.body);
  sendSuccess(res, null, { message: 'Your password has been reset. You can now sign in.' });
}
