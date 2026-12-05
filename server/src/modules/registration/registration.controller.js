import { getRequestMeta } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { setRefreshCookie } from '../auth/auth.controller.js';
import * as registrationService from './registration.service.js';

export async function resolveQr(req, res) {
  sendSuccess(res, await registrationService.resolveQrCode(req.validated.params.token));
}

export async function resolveHostelQr(req, res) {
  sendSuccess(res, await registrationService.resolveHostelQrCode(req.validated.params.token));
}

export async function start(req, res) {
  const result = await registrationService.startRegistration(req.body, getRequestMeta(req));
  sendSuccess(res, result, { message: `We've sent a verification code to ${result.destination}.` });
}

export async function resend(req, res) {
  const result = await registrationService.resendCode(req.body);
  sendSuccess(res, result, { message: `A new code has been sent to ${result.destination}.` });
}

export async function complete(req, res) {
  const session = await registrationService.completeRegistration(req.body, getRequestMeta(req));
  setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
  sendCreated(res, { accessToken: session.accessToken, user: session.user }, { message: 'Your account has been created.' });
}
