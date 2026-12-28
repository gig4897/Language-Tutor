/**
 * Own-server mode, the guarded edges: a server that is closed to new accounts, and the lock on
 * the password check when deleting an account.
 *
 * Needs a second server at E2E_CLOSED_SERVER_URL started WITHOUT `ALLOW_SIGNUP` (so only the
 * first account can be created) on an empty database. Skipped when the variable is not set.
 * The account it creates ends up locked against deletion for 15 minutes, so it is removed
 * straight from the database (DATABASE_URL, from the environment or .env.local).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { closeBrowser, expectClean, openApp, PHONE, shot, until } from '../lib/harness.mjs';

after(closeBrowser);

const SERVER = process.env.E2E_CLOSED_SERVER_URL;
const EMAIL = `e2e-owner-${Date.now()}@example.test`;
const PASSWORD = 'correct horse battery 42';
const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json', origin: SERVER }, body: JSON.stringify(body) });

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (!existsSync('.env.local')) return null;
  return readFileSync('.env.local', 'utf8').split('\n').find((line) => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length) ?? null;
}

async function removeAccount(email) {
  const url = databaseUrl();
  if (!url) return false;
  const { Client } = createRequire(import.meta.url)('pg');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('delete from "user" where email = $1', [email]);
    return true;
  } finally {
    await client.end();
  }
}

test('own server: closed to new accounts, and locked after too many wrong passwords', { skip: SERVER ? false : 'set E2E_CLOSED_SERVER_URL to a server started without ALLOW_SIGNUP' }, async () => {
  // The first account is the owner's: allowed even though sign-up was never opened.
  const first = await fetch(`${SERVER}/api/auth/sign-up/email`, json({ email: EMAIL, password: PASSWORD, name: 'Owner' }));
  assert.equal(first.status, 200, 'the first account can be created');
  const health = await (await fetch(`${SERVER}/api/health`)).json();
  assert.equal(health.signup, false, 'after that the server reports that it takes no new accounts');
  const second = await fetch(`${SERVER}/api/auth/sign-up/email`, json({ email: `second-${EMAIL}`, password: PASSWORD }));
  assert.equal(second.status, 403);

  const { page, problems, context } = await openApp({ viewport: PHONE, base: SERVER });
  try {
    /* ── a newcomer on this server is told plainly, and offered sign-in only ── */
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Account' });
    await section.waitFor();
    assert.equal(await section.getByRole('button', { name: 'Sign in or create an account' }).count(), 0);
    await section.getByRole('button', { name: 'Sign in', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Sign in' });
    await sheet.waitFor();
    assert.match(await sheet.innerText(), /This server is not taking new accounts\. Whoever runs it can set ALLOW_SIGNUP=true, create the accounts, then set it back to false\./);
    assert.equal(await sheet.getByRole('radio', { name: 'New here' }).count(), 0, 'no way to try creating one');
    await shot(page, 'o-10-signup-closed', { fullPage: false });

    /* ── the owner signs in; a wrong password says so ── */
    await sheet.getByLabel('Email').fill(EMAIL);
    await sheet.getByLabel('Password', { exact: true }).fill('not the password');
    await sheet.getByRole('button', { name: 'Sign in' }).click();
    await sheet.getByText("That email and password don't match. Check them and try again.").waitFor({ timeout: 15_000 });
    await sheet.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await sheet.getByRole('button', { name: 'Sign in' }).click();
    await until(async () => (await section.innerText()).includes('Owner') || (await section.innerText()).includes(EMAIL), 'to be signed in', { timeout: 20_000 });

    /* ── deleting: the password every time; five wrong ones lock the check ── */
    await section.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
    const password = dialog.getByLabel('Your password');
    await password.waitFor();
    let locked = null;
    for (let attempt = 1; attempt <= 7 && !locked; attempt++) {
      await password.fill(`wrong guess ${attempt}`);
      await dialog.getByRole('button', { name: 'Delete everything' }).click();
      await until(async () => /That password isn't right\.|Too many attempts/.test(await dialog.innerText()), 'an answer to the wrong password', { timeout: 15_000 });
      const text = await dialog.innerText();
      if (/Too many attempts/.test(text)) locked = { attempt, message: text.match(/Too many attempts[^\n]*/)[0] };
      else await page.waitForTimeout(150);
    }
    assert.ok(locked, 'the check locks after a few wrong passwords');
    console.log(`  locked on attempt ${locked.attempt}: “${locked.message}”`);
    assert.equal(locked.attempt, 6, 'five wrong passwords are allowed; the sixth is refused');
    assert.match(locked.message, /Try again in about 1[45] minutes\./);
    assert.match(await dialog.innerText(), /Your account was not deleted/);
    await shot(page, 'o-11-delete-locked', { fullPage: false });
    // Even the right password is refused while the lock holds — and the account is still there.
    await password.fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await page.waitForTimeout(800);
    assert.match(await dialog.innerText(), /Too many attempts/);
    assert.match(await section.innerText(), /Signed in|Owner/);

    expectClean(problems, [/\/api\/account/, /\/api\/auth\/sign-in/]);
  } catch (error) {
    await shot(page, 'o-failure-closed').catch(() => {});
    throw error;
  } finally {
    await context.close();
    const removed = await removeAccount(EMAIL).catch(() => false);
    if (!removed) console.log(`  could not remove ${EMAIL} from the database; remove it by hand`);
  }
});
