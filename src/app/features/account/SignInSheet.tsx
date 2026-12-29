/**
 * Create an account or sign in. Email and a password — nothing else exists yet (no password
 * reset, no email verification), so nothing else is offered.
 *
 * Accounts live on the learner's own server (there is no central service), so the wording is
 * about "this server". The app works without an account. Signing in adds what was learned on
 * this device as a guest to the account and starts keeping devices in step.
 */
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { Account } from '@/contracts';
import { AuthError, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/data';
import { Banner, Button, IconButton, SegmentedControl, Sheet, TextField, useToast } from '@/ui';
import { useServices } from '../../services';
import { authCode, authMessage } from './format';

export type AccountMode = 'signup' | 'signin';

export interface SignInSheetProps {
  open: boolean;
  onClose: () => void;
  /** Which form to show first. */
  mode?: AccountMode;
  onSignedIn?: (result: { account: Account; mode: AccountMode; hadGuestProgress: boolean }) => void;
}

const looksLikeEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());

export function SignInSheet({ open, onClose, mode: initialMode = 'signup', onSignedIn }: SignInSheetProps) {
  const { auth, sync, server } = useServices();
  const { toast } = useToast();
  const formId = useId();
  /** The person running the server can close it to new accounts; then there is only signing in. */
  const closed = server.signup === false;
  const [chosen, setMode] = useState<AccountMode>(initialMode);
  const mode: AccountMode = closed ? 'signin' : chosen;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: 'email' | 'password' | 'form'; message: string; code?: string | null } | null>(null);

  // Each time the sheet opens, start from the form that was asked for, without a stale error.
  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setProblem(null);
    setPassword('');
    setReveal(false);
  }, [open, initialMode]);

  const submit = async () => {
    if (!looksLikeEmail(email)) {
      setProblem({ field: 'email', message: 'Enter your email address, like name@example.com.' });
      return;
    }
    if (mode === 'signup' && password.length < PASSWORD_MIN_LENGTH) {
      setProblem({ field: 'password', message: `Use at least ${PASSWORD_MIN_LENGTH} characters. A few words in a row work well.` });
      return;
    }
    if (mode === 'signup' && password.length > PASSWORD_MAX_LENGTH) {
      setProblem({ field: 'password', message: `Passwords can be up to ${PASSWORD_MAX_LENGTH} characters.` });
      return;
    }
    if (password.length === 0) {
      setProblem({ field: 'password', message: 'Enter your password.' });
      return;
    }
    setProblem(null);
    setBusy(true);
    // Whatever was learned here before signing in becomes part of the account.
    const before = sync.status();
    const hadGuestProgress = before.state === 'signed-out' && before.pending > 0;
    try {
      const account = mode === 'signup' ? await auth.signUp(email, password) : await auth.signIn(email, password);
      toast({
        tone: 'success',
        title: mode === 'signup' ? 'Account created' : 'Signed in',
        description: hadGuestProgress
          ? 'What you learned on this device as a guest has been added to your account.'
          : mode === 'signup'
            ? 'Your progress will now follow you between devices.'
            : 'Your progress is on its way to this device.',
      });
      setPassword('');
      onSignedIn?.({ account, mode, hadGuestProgress });
      onClose();
    } catch (error) {
      const code = authCode(error);
      const field = code === 'invalid_email' || code === 'email_taken' ? 'email' : code === 'weak_password' || code === 'wrong_password' || code === 'invalid_credentials' ? 'password' : 'form';
      setProblem({ field, message: authMessage(error), code });
    } finally {
      setBusy(false);
    }
  };

  const signup = mode === 'signup';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={signup ? 'Create an account' : 'Sign in'}
      description="So your progress follows you from one device to the next. This server keeps your learning history and your email — never your model key."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {signup ? 'Create account' : 'Sign in'}
          </Button>
        </>
      }
    >
      {closed ? (
        <p className="rounded-lg bg-sunken px-4 py-3 text-sm text-muted">{new AuthError('signup_closed').message}</p>
      ) : (
        <SegmentedControl
          label="Account"
          fullWidth
          value={mode}
          onChange={(next) => {
            setMode(next);
            setProblem(null);
          }}
          options={[
            { value: 'signup', label: 'New here' },
            { value: 'signin', label: 'I have an account' },
          ]}
        />
      )}
      <form
        id={formId}
        noValidate
        className="mt-5 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void submit();
        }}
      >
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete={signup ? 'email' : 'username'}
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={
            problem?.field === 'email' ? (
              <>
                {problem.message}{' '}
                {problem.code === 'email_taken' ? (
                  <button
                    type="button"
                    className="font-semibold underline underline-offset-4"
                    onClick={() => {
                      setMode('signin');
                      setProblem(null);
                    }}
                  >
                    Sign in instead
                  </button>
                ) : null}
              </>
            ) : undefined
          }
        />
        <TextField
          label="Password"
          type={reveal ? 'text' : 'password'}
          name="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          autoCapitalize="none"
          spellCheck={false}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={signup ? `At least ${PASSWORD_MIN_LENGTH} characters. There is no password reset yet, so keep it somewhere safe.` : undefined}
          error={problem?.field === 'password' ? problem.message : undefined}
          trailing={
            <IconButton
              size="sm"
              tooltip={false}
              label={reveal ? 'Hide password' : 'Show password'}
              aria-pressed={reveal}
              icon={reveal ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              onClick={() => setReveal((value) => !value)}
            />
          }
        />
        {problem?.field === 'form' ? (
          <Banner tone="correction" live title="That did not go through">
            {problem.message} Nothing you have learned is affected.
          </Banner>
        ) : null}
      </form>
    </Sheet>
  );
}
