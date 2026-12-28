import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, AuthClient, SyncEngine, SyncStatus } from '@/contracts';
import { AuthError, PASSWORD_MIN_LENGTH } from '@/data';
import { useLangStore } from '../../hooks';
import { makeServices, OWN_SERVER, renderScreen, resetDevice } from '../settings/testing';
import { AccountSection, describeSync } from './AccountSection';
import { timeAgo } from './format';

const clearLocalData = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/data', async (original) => ({ ...(await original<typeof import('@/data')>()), clearLocalData }));

const ANA: Account = { id: 'u1', email: 'ana@example.com' };

/** An auth client and sync engine whose answers the test controls. */
function fakes(initial: Account | null = null, status: Partial<SyncStatus> = {}) {
  let account = initial;
  const listeners = new Set<(account: Account | null) => void>();
  const set = (next: Account | null) => {
    account = next;
    listeners.forEach((listener) => listener(account));
    emit({ ...sync.status(), state: next ? 'idle' : 'signed-out' });
  };
  const auth = {
    current: vi.fn(async () => account),
    signUp: vi.fn(async (email: string) => (set({ id: 'u1', email }), account!)),
    signIn: vi.fn(async (email: string) => (set({ id: 'u1', email }), account!)),
    signOut: vi.fn(async () => set(null)),
    deleteAccount: vi.fn(async (_password?: string) => set(null)),
    subscribe: (listener: (account: Account | null) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
  } satisfies AuthClient;
  let current: SyncStatus = { state: initial ? 'idle' : 'signed-out', pending: 0, lastSyncedAt: initial ? Date.now() - 120_000 : null, ...status };
  const syncListeners = new Set<(status: SyncStatus) => void>();
  const emit = (next: SyncStatus) => {
    current = next;
    syncListeners.forEach((listener) => listener(current));
  };
  const sync = {
    status: () => current,
    syncNow: vi.fn(async () => (emit({ state: 'idle', pending: 0, lastSyncedAt: Date.now() }), current)),
    subscribe: (listener: (status: SyncStatus) => void) => (syncListeners.add(listener), () => void syncListeners.delete(listener)),
  } satisfies SyncEngine;
  return { auth, sync, emit };
}

function setup(initial: Account | null = null, status: Partial<SyncStatus> = {}) {
  const f = fakes(initial, status);
  const view = renderScreen(<AccountSection />, { services: makeServices({ auth: f.auth, sync: f.sync, server: OWN_SERVER }), path: '/settings' });
  return { ...view, ...f };
}

async function fill(sheet: HTMLElement, email: string, password: string) {
  fireEvent.change(within(sheet).getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(within(sheet).getByLabelText('Password'), { target: { value: password } });
}

beforeEach(() => {
  resetDevice('fr');
  clearLocalData.mockClear();
});
afterEach(cleanup);

describe('account — signing up and in', () => {
  it('a guest is told the app works without an account, and what one adds', async () => {
    setup();
    expect(await screen.findByText('You are using the app as a guest')).toBeInTheDocument();
    expect(screen.getByText(/Everything works without an account/)).toBeInTheDocument();
    // nothing that does nothing: no password reset, no email verification
    expect(screen.queryByText(/forgot|reset your password|verify/i)).not.toBeInTheDocument();
  });

  it('checks the email and the password rule before asking the server', async () => {
    const { auth } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in or create an account' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('radio', { name: 'New here' }));
    const sheet = await screen.findByRole('dialog', { name: 'Create an account' });
    expect(within(sheet).getByText(new RegExp(`At least ${PASSWORD_MIN_LENGTH} characters\\. There is no password reset yet`))).toBeInTheDocument();
    await fill(sheet, 'not-an-email', 'longenoughpassword');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create account' }));
    expect(await within(sheet).findByText(/Enter your email address/)).toBeInTheDocument();
    await fill(sheet, 'ana@example.com', 'short');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create account' }));
    expect(await within(sheet).findByText(new RegExp(`Use at least ${PASSWORD_MIN_LENGTH} characters`))).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('first sign-in says that what was learned as a guest has been added to the account', async () => {
    const { auth } = setup(null, { pending: 37 });
    expect(await screen.findByText(/Everything you have learned is kept on this device/)).toBeInTheDocument();
    // with progress on the device, the sheet opens on "New here"
    fireEvent.click(screen.getByRole('button', { name: 'Sign in or create an account' }));
    const sheet = await screen.findByRole('dialog', { name: 'Create an account' });
    await fill(sheet, 'ana@example.com', 'correct horse battery');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('What you learned on this device as a guest has been added to your account.')).toBeInTheDocument();
    expect(auth.signUp).toHaveBeenCalledWith('ana@example.com', 'correct horse battery');
    expect(await screen.findByText('ana@example.com')).toBeInTheDocument();
  });

  it.each([
    ['email_taken', 'signup'],
    ['invalid_credentials', 'signin'],
    ['rate_limited', 'signin'],
    ['offline', 'signin'],
    ['server', 'signup'],
  ] as const)('%s: the message written for the learner is shown as it is, and nothing is lost', async (code, mode) => {
    const message = new AuthError(code).message;
    expect(message).not.toMatch(/\bour\b|\bwe\b/i);
    const { auth } = setup();
    auth.signUp.mockRejectedValue(new AuthError(code));
    auth.signIn.mockRejectedValue(new AuthError(code));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in or create an account' }));
    if (mode === 'signup') fireEvent.click(within(await screen.findByRole('dialog')).getByRole('radio', { name: 'New here' }));
    const sheet = await screen.findByRole('dialog');
    await fill(sheet, 'ana@example.com', 'correct horse battery');
    fireEvent.click(within(sheet).getByRole('button', { name: mode === 'signup' ? 'Create account' : 'Sign in' }));
    await waitFor(() => expect(sheet.textContent).toContain(message));
    expect(within(sheet).getByLabelText('Email')).toHaveValue('ana@example.com'); // the form keeps what was typed
    if (code === 'email_taken') {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Sign in instead' }));
      expect(await screen.findByRole('dialog', { name: 'Sign in' })).toBeInTheDocument();
    }
  });

  it('a server that refuses a new account: its own message is what the learner sees', async () => {
    const { auth } = setup();
    const closed = new AuthError('signup_closed');
    auth.signUp.mockRejectedValue(closed);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in or create an account' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('radio', { name: 'New here' }));
    const sheet = await screen.findByRole('dialog');
    await fill(sheet, 'ana@example.com', 'correct horse battery');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create account' }));
    expect(closed.message).toMatch(/server/i);
    await waitFor(() => expect(sheet.textContent).toContain(closed.message));
  });

  it('a server that is closed to new accounts offers only signing in, and says why', async () => {
    const f = fakes(null, { pending: 12 });
    renderScreen(<AccountSection />, { services: makeServices({ auth: f.auth, sync: f.sync, server: { ...OWN_SERVER, signup: false } }), path: '/settings' });
    expect(screen.queryByRole('button', { name: 'Sign in or create an account' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sign in' });
    expect(within(sheet).queryByRole('radio', { name: 'New here' })).not.toBeInTheDocument();
    expect(sheet.textContent).toContain(new AuthError('signup_closed').message);
    await fill(sheet, 'ana@example.com', 'correct horse battery');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(f.auth.signIn).toHaveBeenCalled());
    expect(f.auth.signUp).not.toHaveBeenCalled();
  });

  it('the wording is about this server, never a service of ours', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in or create an account' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sign in' });
    expect(sheet.textContent).toMatch(/This server keeps your learning history and your email — never your model key/);
    expect(sheet.textContent).not.toMatch(/\bwe\b|\bour\b/i);
  });
});

describe('account — signed in', () => {
  it('shows the sync status and syncs on request', async () => {
    const { sync, emit } = setup(ANA);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(screen.getByText(/Last synced 2 minutes ago/)).toBeInTheDocument();
    act(() => emit({ state: 'error', pending: 3, lastSyncedAt: null, error: 'The server could not be reached.' }));
    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(screen.getByText(/The server could not be reached\. 3 changes on this device are waiting to be saved\. It will try again by itself\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(sync.syncNow).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
  });

  it('describes every sync state in words', () => {
    const now = 10_000_000;
    expect(describeSync({ state: 'syncing', pending: 2, lastSyncedAt: null }).label).toBe('Saving');
    expect(describeSync({ state: 'offline', pending: 1, lastSyncedAt: null }).detail).toMatch(/1 change on this device is waiting to be saved\. They will be saved when you are back online/);
    expect(describeSync({ state: 'idle', pending: 0, lastSyncedAt: now - 3_600_000 }, now).detail).toBe('Last synced 1 hour ago.');
    expect(timeAgo(now - 10_000, now)).toBe('just now');
    expect(timeAgo(now - 3 * 86_400_000, now)).toBe('3 days ago');
  });

  it('signing out asks whether this device keeps its copy — keeping it', async () => {
    const { auth } = setup(ANA);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of this device?' });
    expect(within(dialog).getByText('Keep it.')).toBeInTheDocument();
    expect(within(dialog).getByText('Remove it.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out and keep it' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(clearLocalData).not.toHaveBeenCalled();
    expect(useLangStore.getState().chosen).toBe('fr');
    expect(await screen.findByText('You are using the app as a guest')).toBeInTheDocument();
  });

  it('signing out and removing this device’s data clears it and starts again', async () => {
    const { auth } = setup(ANA);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of this device?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out and remove it' }));
    await waitFor(() => expect(clearLocalData).toHaveBeenCalledTimes(1));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(useLangStore.getState().chosen).toBeNull();
    expect(await screen.findByTestId('landing')).toHaveAttribute('data-path', '/welcome');
  });

  it('removing is off while changes have not reached the account, with a way to sync first', async () => {
    const { auth, sync } = setup(ANA, { pending: 4 });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of this device?' });
    expect(within(dialog).getByText('4 changes have not reached your account yet')).toBeInTheDocument();
    const remove = within(dialog).getByRole('button', { name: 'Sign out and remove it' });
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(remove);
    expect(auth.signOut).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(sync.syncNow).toHaveBeenCalled());
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Sign out and remove it' })).not.toHaveAttribute('aria-disabled'));
  });

  it('a sign-out that cannot reach the server leaves the learner signed in and says so', async () => {
    const { auth } = setup(ANA);
    auth.signOut.mockRejectedValue(new AuthError('offline'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out of this device?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out and remove it' }));
    expect(await within(dialog).findByText('You are still signed in')).toBeInTheDocument();
    expect(clearLocalData).not.toHaveBeenCalled();
  });

  it('deleting the account is confirmed and always asks for the password', async () => {
    const { auth } = setup(ANA);
    auth.deleteAccount.mockRejectedValueOnce(new AuthError('wrong_password'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    expect(within(dialog).getByText(/permanently deletes the account for ana@example\.com .* on this server.* It cannot be undone/)).toBeInTheDocument();
    // The password is asked for straight away — the server requires it however recent the sign-in.
    const password = within(dialog).getByLabelText('Your password');
    expect(within(dialog).getByText(/always needs its password/)).toBeInTheDocument();

    // Without it nothing is sent.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    expect(await within(dialog).findByText('Enter your password to confirm.')).toBeInTheDocument();
    expect(auth.deleteAccount).not.toHaveBeenCalled();

    fireEvent.change(password, { target: { value: 'wrong one' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    expect(await within(dialog).findByText("That password isn't right.")).toBeInTheDocument();
    expect(auth.deleteAccount).toHaveBeenLastCalledWith('wrong one');

    fireEvent.change(password, { target: { value: 'correct horse battery' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(auth.deleteAccount).toHaveBeenLastCalledWith('correct horse battery'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete your account?' })).not.toBeInTheDocument());
  });

  it('says so, and for how long, when too many wrong passwords have locked the check', async () => {
    const { auth } = setup(ANA);
    auth.deleteAccount.mockRejectedValueOnce(new AuthError('rate_limited', { status: 429, retryAfter: 900 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'a sixth wrong guess' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    expect(await within(dialog).findByText('Your account was not deleted')).toBeInTheDocument();
    expect(within(dialog).getByText('Too many attempts. Try again in about 15 minutes.')).toBeInTheDocument();
    // Nothing was deleted, and the dialog is still there to try again later.
    expect(screen.getByRole('dialog', { name: 'Delete your account?' })).toBeInTheDocument();
  });

  it('“Keep my account” deletes nothing', async () => {
    const { auth } = setup(ANA);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account…' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete your account?' })).getByRole('button', { name: 'Keep my account' }));
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });
});
