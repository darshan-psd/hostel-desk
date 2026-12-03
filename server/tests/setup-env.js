// Loaded with `node --import` before any test module, so it runs before
// src/config/env.js reads the environment.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://localhost:5432/hostel_desk_test';
process.env.BCRYPT_ROUNDS = '4';
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET ||= 'test-only-secret-that-is-long-enough-for-hs256';
process.env.SEED_ADMIN_PASSWORD = 'Admin@12345';
process.env.SEED_DEMO_PASSWORD = 'Demo@12345';
process.env.SEED_ADMIN_FORCE_PASSWORD_CHANGE = 'true';
process.env.DEV_SHOW_OTP = 'false';
// Never send real email from tests, whatever server/.env says.
process.env.EMAIL_TRANSPORT = 'console';
process.env.UPLOAD_DIR = 'storage/test-uploads';
process.env.MAX_UPLOAD_MB = '1';
