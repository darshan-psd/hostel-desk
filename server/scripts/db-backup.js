import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../src/config/env.js';

/**
 * Back up the database to server/backups/<db>-<timestamp>.dump (pg_dump custom
 * format; restore with pg_restore). Credentials are passed to pg_dump through
 * environment variables, never on the command line or in the output.
 *
 *   npm run db:backup                 uses DATABASE_URL
 *   PG_DUMP=/path/to/pg_dump npm run db:backup   when the default pg_dump is older than the server
 */
const url = new URL(env.DATABASE_URL);
const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
const dir = path.resolve(import.meta.dirname, '..', 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = path.join(dir, `${database}-${stamp}.dump`);

const child = spawn(process.env.PG_DUMP || 'pg_dump', ['--format=custom', '--no-owner', `--file=${file}`], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database,
  },
});
child.on('exit', (code) => {
  if (code === 0) {
    console.log(`✔  Backup written to backups/${path.basename(file)}`);
  } else {
    fs.rmSync(file, { force: true });
    console.error('✖  pg_dump failed. If it reports a version mismatch, set PG_DUMP to the pg_dump that matches your server.');
    process.exitCode = 1;
  }
});
