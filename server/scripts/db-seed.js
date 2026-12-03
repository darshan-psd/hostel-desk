import { closePool } from '../src/config/db.js';
import { runSeeds } from '../src/db/seeds/index.js';
import { printAccounts } from './print-accounts.js';

const demo = process.argv.includes('--demo');

try {
  const accounts = await runSeeds({ demo });
  console.log('✔  Seeding complete');
  printAccounts(accounts);
} catch (err) {
  console.error(`✖  Seeding failed: ${err.message}`);
  if (err.code === '42P01') console.error('   Tables are missing — run `npm run db:migrate` first.');
  process.exitCode = 1;
} finally {
  await closePool();
}
