// Send one test email using the settings in server/.env:  npm run email:test -- you@example.org
import { env } from '../src/config/env.js';
import { sendEmail } from '../src/integrations/email/index.js';

const to = process.argv[2];
if (!to) {
  console.error('Usage: npm run email:test -- recipient@address');
  process.exit(1);
}

try {
  const result = await sendEmail({
    to,
    subject: 'Hostel Desk test email',
    text: `This is a test from Hostel Help & Maintenance Desk.\n\nTransport: ${env.EMAIL_TRANSPORT}${env.EMAIL_TRANSPORT === 'smtp' ? ` (${env.SMTP_HOST} as ${env.SMTP_USER})` : ''}.\nIf you can read this, email delivery works.`,
  });
  console.log(result.delivered ? `✔  Sent to ${to} via ${result.transport}` : `⚠  Not sent (${result.skipped ? 'placeholder address' : 'unknown reason'})`);
} catch (err) {
  console.error(`✖  Sending failed: ${err.message}`);
  process.exitCode = 1;
}
