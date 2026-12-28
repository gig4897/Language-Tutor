/**
 * The account card on the settings screen: who is signed in, whether this device is in step
 * with the account, signing out (keeping or removing this device's copy) and deleting the
 * account. Signed out, it explains that the app works as a guest and offers an account.
 */
import { CloudOff, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Account, SyncStatus } from '@/contracts';
import { clearLocalData } from '@/data';
import { Avatar, Banner, Button, Card, Dialog, Skeleton, Tag, TextField, useToast } from '@/ui';
import type { TagTone } from '@/ui';
import { useAccount, useLangStore, useOnline, useSyncStatus } from '../../hooks';
import { useServices } from '../../services';
import { authCode, authMessage, plural, timeAgo } from './format';
import { SignInSheet } from './SignInSheet';
import type { AccountMode } from './SignInSheet';

/** One line on where things stand between this device and the account. */
export function describeSync(status: SyncStatus, now: number = Date.now()): { tone: TagTone; label: string; detail: string } {
  const waiting = status.pending > 0 ? `${plural(status.pending, 'change')} on this device ${status.pending === 1 ? 'is' : 'are'} waiting to be saved.` : '';
  switch (status.state) {
    case 'syncing':
      return { tone: 'primary', label: 'Saving', detail: 'Bringing this device and your account into step.' };
    case 'offline':
      return { tone: 'neutral', label: 'Offline', detail: waiting ? `${waiting} They will be saved when you are back online.` : 'Nothing is waiting. Syncing picks up when you are back online.' };
    case 'error':
      return { tone: 'correction', label: 'Not saved yet', detail: `${status.error ?? 'Syncing did not work just now.'} ${waiting} It will try again by itself.`.replace(/\s+/g, ' ').trim() };
    case 'signed-out':
      return { tone: 'neutral', label: 'On this device only', detail: 'Nothing is being synced.' };
    default:
      return status.pending > 0
        ? { tone: 'neutral', label: 'Saving soon', detail: waiting }
        : { tone: 'known', label: 'Up to date', detail: status.lastSyncedAt ? `Last synced ${timeAgo(status.lastSyncedAt, now)}.` : 'Everything on this device is saved to your account.' };
  }
}

export function AccountSection() {
  const account = useAccount();
  const status = useSyncStatus();
  const [sheet, setSheet] = useState<AccountMode | null>(null);
  const [lastMode, setLastMode] = useState<AccountMode>('signup');

  const openSheet = (mode: AccountMode) => {
    setLastMode(mode);
    setSheet(mode);
  };

  if (account === undefined) {
    return (
      <Card aria-busy="true">
        <span className="sr-only" role="status">
          Checking your account
        </span>
        <Skeleton lines={2} />
      </Card>
    );
  }

  return (
    <>
      {account ? <SignedIn account={account} status={status} /> : <SignedOut status={status} onOpen={openSheet} />}
      <SignInSheet open={sheet !== null} mode={lastMode} onClose={() => setSheet(null)} />
    </>
  );
}

function SignedOut({ status, onOpen }: { status: SyncStatus; onOpen: (mode: AccountMode) => void }) {
  const { server } = useServices();
  const closed = server.signup === false;
  // Someone with progress here most likely wants an account for it; otherwise they have one already.
  const mode: AccountMode = closed || status.pending === 0 ? 'signin' : 'signup';
  return (
    <Card>
      <div className="flex items-start gap-4">
        <Avatar />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">You are using the app as a guest</p>
          <p className="mt-0.5 text-sm text-muted">
            {status.pending > 0
              ? 'Everything you have learned is kept on this device. An account on this server keeps a copy and brings it to your other devices.'
              : 'Everything works without an account, and what you learn is kept on this device. An account on this server brings it to your other devices.'}
          </p>
        </div>
      </div>
      <div className="mt-5">
        <Button variant="secondary" className="max-w-full" onClick={() => onOpen(mode)}>
          {closed ? 'Sign in' : 'Sign in or create an account'}
        </Button>
      </div>
    </Card>
  );
}

function SignedIn({ account, status }: { account: Account; status: SyncStatus }) {
  const { sync } = useServices();
  const online = useOnline();
  const [syncing, setSyncing] = useState(false);
  const [dialog, setDialog] = useState<'signout' | 'delete' | null>(null);
  const described = describeSync(status);
  const busy = syncing || status.state === 'syncing';

  const syncNow = async () => {
    setSyncing(true);
    try {
      await sync.syncNow();
    } catch {
      // The status line reports what happened; nothing is lost.
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={account.name} email={account.email} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-ink">{account.name ?? account.email}</p>
            {account.name ? <p className="truncate text-sm text-muted">{account.email}</p> : <p className="text-sm text-muted">Signed in</p>}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-sunken px-4 py-3">
          <div className="min-w-0 flex-1 basis-56" role="status">
            <Tag tone={described.tone} srPrefix="Sync" icon={status.state === 'offline' ? <CloudOff className="size-3.5" /> : undefined}>
              {described.label}
            </Tag>
            <p className="mt-1.5 text-sm text-muted">{described.detail}</p>
          </div>
          <Button variant="secondary" size="sm" loading={busy} disabled={!online} leading={<RefreshCw className="size-4" />} onClick={() => void syncNow()}>
            Sync now
          </Button>
        </div>

        <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4">
          <Button variant="ghost" onClick={() => setDialog('signout')}>
            Sign out
          </Button>
          <Button variant="caution" onClick={() => setDialog('delete')}>
            Delete account…
          </Button>
        </div>
      </Card>
      <SignOutDialog open={dialog === 'signout'} onClose={() => setDialog(null)} status={status} onSyncNow={syncNow} syncing={busy} />
      <DeleteAccountDialog open={dialog === 'delete'} onClose={() => setDialog(null)} email={account.email} />
    </>
  );
}

/**
 * Signing out asks one question: should this device keep its copy of your progress? Removing
 * it is only offered once everything has reached the account, so nothing can be lost by it.
 */
function SignOutDialog({ open, onClose, status, onSyncNow, syncing }: { open: boolean; onClose: () => void; status: SyncStatus; onSyncNow: () => Promise<void>; syncing: boolean }) {
  const { auth } = useServices();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<'keep' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsaved = status.pending;

  const signOut = async (remove: boolean) => {
    setBusy(remove ? 'remove' : 'keep');
    setError(null);
    try {
      await auth.signOut();
      if (remove) {
        await clearLocalData();
        useLangStore.getState().clear();
        toast({ tone: 'info', title: 'Signed out', description: 'Your progress was removed from this device. It is still in your account.' });
        onClose();
        void navigate('/welcome', { replace: true });
        return;
      }
      toast({ tone: 'info', title: 'Signed out', description: 'Your progress stays on this device and comes back into view when you sign in again.' });
      onClose();
    } catch (failure) {
      setError(authMessage(failure));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="Sign out of this device?"
      description="Your account on this server keeps everything that has been synced. Choose what happens to the copy on this device."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Stay signed in
          </Button>
          <Button variant="secondary" loading={busy === 'remove'} disabled={unsaved > 0 || busy === 'keep'} onClick={() => void signOut(true)}>
            Sign out and remove it
          </Button>
          <Button loading={busy === 'keep'} disabled={busy === 'remove'} onClick={() => void signOut(false)}>
            Sign out and keep it
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-3 text-sm text-muted">
        <li>
          <span className="font-semibold text-ink">Keep it.</span> Your progress stays stored here, out of view, and reappears when you sign in again. Best on your own phone or computer.
        </li>
        <li>
          <span className="font-semibold text-ink">Remove it.</span> Your learning history is erased from this device and the app starts fresh. Best on a shared or borrowed device. Model connections and their keys are separate: remove those under Connect a model.
        </li>
      </ul>
      {unsaved > 0 ? (
        <Banner
          tone="new"
          className="mt-4"
          title={`${plural(unsaved, 'change')} ${unsaved === 1 ? 'has' : 'have'} not reached your account yet`}
          action={
            <Button size="sm" variant="secondary" loading={syncing} onClick={() => void onSyncNow()}>
              Sync now
            </Button>
          }
        >
          Removing this device’s copy now would lose {unsaved === 1 ? 'it' : 'them'}, so that choice is off until syncing has finished. Keeping it is safe.
        </Banner>
      ) : null}
      {error ? (
        <Banner tone="correction" live className="mt-4" title="You are still signed in">
          {error}
        </Banner>
      ) : null}
    </Dialog>
  );
}

/** Deleting is permanent, so it is confirmed — and with the password when the sign-in is not recent. */
function DeleteAccountDialog({ open, onClose, email }: { open: boolean; onClose: () => void; email: string }) {
  const { auth } = useServices();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ field: 'password' | 'form'; message: string } | null>(null);

  const close = () => {
    setNeedsPassword(false);
    setPassword('');
    setError(null);
    onClose();
  };

  const remove = async () => {
    if (needsPassword && !password) {
      setError({ field: 'password', message: 'Enter your password to confirm.' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.deleteAccount(needsPassword ? password : undefined);
      toast({ tone: 'info', title: 'Account deleted', description: 'Your account and everything synced to it are gone from this server.' });
      close();
    } catch (failure) {
      const code = authCode(failure);
      if (code === 'reauth_required') {
        // The sign-in is more than a day old: the server wants the password before it deletes.
        setNeedsPassword(true);
        setError(needsPassword ? { field: 'password', message: authMessage(failure) } : null);
      } else if (code === 'wrong_password' || code === 'invalid_credentials') {
        setNeedsPassword(true);
        setError({ field: 'password', message: authMessage(failure) });
      } else {
        setError({ field: 'form', message: authMessage(failure) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      size="md"
      title="Delete your account?"
      description={`This permanently deletes the account for ${email} and all the learning history saved to it on this server, for every device. It cannot be undone.`}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Keep my account
          </Button>
          <Button variant="caution" loading={busy} onClick={() => void remove()}>
            Delete everything
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">Model connections and keys were never part of your account; they stay on this device until you remove them.</p>
      {needsPassword ? (
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void remove();
          }}
        >
          <TextField
            label="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            hint="It has been a while since you signed in, so we ask once more before deleting."
            error={error?.field === 'password' ? error.message : undefined}
          />
        </form>
      ) : null}
      {error?.field === 'form' ? (
        <Banner tone="correction" live className="mt-4" title="Your account was not deleted">
          {error.message}
        </Banner>
      ) : null}
    </Dialog>
  );
}
