import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { maskEmail } from '../../utils/mask.js';

/**
 * Email delivery behind a small transport interface:
 *   - "console": prints messages to the server log (development) and keeps
 *     them in memory during tests (see `testOutbox`).
 *   - "smtp":    sends real email through the SMTP server in server/.env
 *                (Gmail with an App Password, Brevo, the college mail server…).
 *
 * Addresses on reserved example/test domains (RFC 2606, e.g. the demo
 * accounts' @example.com) are never sent to a real mail server; they are
 * logged and reported as skipped instead of bouncing.
 */
export const testOutbox = [];

const RESERVED_DOMAIN = /@(?:[^@]+\.)?(example\.(?:com|net|org)|[^@]+\.(?:example|test|invalid|localhost))$/i;

export function isDeliverableAddress(address) {
  return typeof address === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) && !RESERVED_DOMAIN.test(address);
}

let smtpTransport;
function smtp() {
  smtpTransport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return smtpTransport;
}

function logToConsole(message, note = 'console transport — not actually sent') {
  const divider = '─'.repeat(60);
  logger.info(
    `\n${divider}\n✉  Email (${note})\n` +
      `From:    ${message.from}\nTo:      ${message.to}\nSubject: ${message.subject}\n` +
      (message.attachments?.length ? `Attachments: ${message.attachments.map((a) => a.filename).join(', ')}\n` : '') +
      `\n${message.text}\n${divider}`,
  );
}

const transports = {
  async console(message) {
    if (env.isTest) {
      testOutbox.push(message);
      return { transport: 'console', delivered: true };
    }
    logToConsole(message);
    return { transport: 'console', delivered: true };
  },

  async smtp(message) {
    if (!isDeliverableAddress(message.to)) {
      logToConsole(message, `skipped — ${message.to} is a placeholder address`);
      return { transport: 'smtp', delivered: false, skipped: true };
    }
    const info = await smtp().sendMail(message);
    logger.info(`✉  Email sent to ${maskEmail(message.to)}: "${message.subject}" (${info.messageId})`);
    return { transport: 'smtp', delivered: true, messageId: info.messageId };
  },
};

/**
 * @param {{ to: string, subject: string, text: string, html?: string,
 *           attachments?: Array<{ filename: string, content: Buffer|string, contentType?: string }> }} message
 * @returns {Promise<{ transport: string, delivered: boolean, skipped?: boolean, messageId?: string }>}
 */
export async function sendEmail({ to, subject, text, html, attachments }) {
  const transport = transports[env.EMAIL_TRANSPORT];
  if (!transport) throw new Error(`Unknown EMAIL_TRANSPORT "${env.EMAIL_TRANSPORT}"`);
  return transport({ from: env.EMAIL_FROM, to, subject, text, html, ...(attachments?.length ? { attachments } : {}) });
}

/** Check SMTP credentials at startup so a bad password shows up immediately in the log. */
export async function verifyEmailTransport() {
  if (env.EMAIL_TRANSPORT !== 'smtp') {
    logger.info('Email: console transport (emails are printed to this log).');
    return;
  }
  try {
    await smtp().verify();
    logger.info(`Email: SMTP ready (${env.SMTP_HOST}:${env.SMTP_PORT} as ${maskEmail(env.SMTP_USER)}).`);
  } catch (err) {
    logger.error(`Email: SMTP login failed (${err.code ?? err.message}). Check SMTP_* in server/.env.`);
  }
}
