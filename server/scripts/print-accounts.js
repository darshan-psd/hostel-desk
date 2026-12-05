/** Print newly created seed accounts so developers know how to sign in. */
export function printAccounts(accounts) {
  if (!accounts.length) {
    console.log('   (no new accounts — existing accounts were left unchanged)');
    return;
  }
  console.log('\n   Accounts created:');
  console.table(accounts.map(({ role, login, password, name }) => ({ role, 'sign in with': login, password, name })));
  if (accounts.some((account) => account.role === 'admin')) {
    console.log('   Admins are asked to choose a new password at first sign-in (SEED_ADMIN_FORCE_PASSWORD_CHANGE).\n');
  }
}
