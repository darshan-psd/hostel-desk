import { withTransaction } from '../../config/db.js';
import { seedCore } from './core.seed.js';
import { seedDemo } from './demo.seed.js';

const toBool = (value, fallback) => (value === undefined ? fallback : ['true', '1', 'yes'].includes(String(value).toLowerCase()));

/**
 * Seed reference data (settings, categories, the three admins) and optionally demo data.
 * Runs in a single transaction and is safe to re-run.
 * @returns {Promise<Array<{role: string, login: string, password: string, name: string}>>} accounts created
 */
export async function runSeeds({ demo = false, log = console.log } = {}) {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';
  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'Demo@12345';
  const forcePasswordChange = toBool(process.env.SEED_ADMIN_FORCE_PASSWORD_CHANGE, true);

  return withTransaction(async (client) => {
    log('→ Core data');
    const accounts = await seedCore(client, { log, adminPassword, forcePasswordChange });
    if (demo) {
      log('→ Demo data');
      accounts.push(...(await seedDemo(client, { log, demoPassword })));
    }
    return accounts;
  });
}
