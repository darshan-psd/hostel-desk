import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path of the `server/` directory. */
export const SERVER_ROOT = path.resolve(__dirname, '../..');

// Values already present in process.env win over the .env file.
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const PLACEHOLDER_SECRET = 'replace-with-a-long-random-secret-at-least-32-chars';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  DATABASE_URL: z.string({ error: 'DATABASE_URL is required' }).min(1, 'DATABASE_URL is required'),
  DB_SSL: z.stringbool().default(false),
  DB_SSL_REJECT_UNAUTHORIZED: z.stringbool().default(true),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

  CLIENT_URL: z.string().default('http://localhost:5173'),
  APP_PUBLIC_URL: z.url().default('http://localhost:5173'),

  JWT_ACCESS_SECRET: z
    .string({ error: 'JWT_ACCESS_SECRET is required' })
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/, 'Use a duration such as 15m or 1h').default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z.stringbool().default(false),
  TRUST_PROXY: z.string().default('false'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  RATE_LIMIT_ENABLED: z.stringbool().default(true),

  EMAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
  EMAIL_FROM: z.string().default('DSU Help Desk <no-reply@example.com>'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  // true = implicit TLS (port 465); false = STARTTLS upgrade (port 587).
  SMTP_SECURE: z.stringbool().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),

  OTP_TTL_MINUTES: z.coerce.number().int().min(2).max(60).default(10),
  // Development convenience only: include registration codes in API responses.
  DEV_SHOW_OTP: z.stringbool().default(false),

  UPLOAD_DIR: z.string().default('storage/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(20).default(5),
  FILE_URL_SECRET: z.string().min(32, 'FILE_URL_SECRET must be at least 32 characters').optional(),
  SIGNED_URL_TTL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),

  SERVE_CLIENT: z.stringbool().default(false),

  // Institution timezone: ticket years, report periods and the report schedule use it.
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  EMAIL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  EMAIL_POLL_SECONDS: z.coerce.number().int().min(1).max(3600).default(5),
  // How often background jobs (overdue alerts, auto-close, graduation checks, report schedule) run.
  JOBS_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(5),
  JOBS_ENABLED: z.stringbool().default(true),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map((issue) => `  • ${issue.path.join('.')}: ${issue.message}`);
  console.error(`\nInvalid environment configuration:\n${lines.join('\n')}\n\nSee server/.env.example.\n`);
  process.exit(1);
}

const raw = parsed.data;

if (raw.EMAIL_TRANSPORT === 'smtp') {
  const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter((key) => !raw[key]);
  if (missing.length) {
    console.error(`\nEMAIL_TRANSPORT=smtp needs ${missing.join(', ')} in server/.env.\n`);
    process.exit(1);
  }
  // Gmail shows app passwords in groups of four; the spaces aren't part of it.
  raw.SMTP_PASS = raw.SMTP_PASS.replace(/\s+/g, '');
}

if (raw.NODE_ENV === 'production') {
  const problems = [];
  if (raw.JWT_ACCESS_SECRET === PLACEHOLDER_SECRET) problems.push('JWT_ACCESS_SECRET is still the example value');
  if (!raw.COOKIE_SECURE) problems.push('COOKIE_SECURE must be true in production (serve over HTTPS)');
  if (raw.DEV_SHOW_OTP) problems.push('DEV_SHOW_OTP must be false in production');
  if (problems.length) {
    console.error(`\nRefusing to start in production:\n${problems.map((p) => `  • ${p}`).join('\n')}\n`);
    process.exit(1);
  }
}

function parseTrustProxy(value) {
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value; // e.g. "loopback" or a comma-separated list of subnets
}

try {
  new Intl.DateTimeFormat('en-IN', { timeZone: raw.APP_TIMEZONE });
} catch {
  console.error(`\nAPP_TIMEZONE "${raw.APP_TIMEZONE}" is not a valid IANA timezone (e.g. Asia/Kolkata).\n`);
  process.exit(1);
}

export const env = Object.freeze({
  ...raw,
  isProd: raw.NODE_ENV === 'production',
  isDev: raw.NODE_ENV === 'development',
  isTest: raw.NODE_ENV === 'test',
  clientOrigins: raw.CLIENT_URL.split(',').map((origin) => origin.trim().replace(/\/$/, '')).filter(Boolean),
  appPublicUrl: raw.APP_PUBLIC_URL.replace(/\/$/, ''),
  trustProxy: parseTrustProxy(raw.TRUST_PROXY),
  uploadDir: path.resolve(SERVER_ROOT, raw.UPLOAD_DIR),
  maxUploadBytes: Math.round(raw.MAX_UPLOAD_MB * 1024 * 1024),
  // Separate key for signed file URLs; derived from the JWT secret when not set.
  fileUrlSecret:
    raw.FILE_URL_SECRET ?? crypto.createHmac('sha256', raw.JWT_ACCESS_SECRET).update('file-url-signing').digest('base64url'),
});
