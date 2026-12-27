/**
 * /settings — PLACEHOLDER for account wiring; the accessibility controls are real.
 *
 * By design this screen holds only: language, model connection, account, accessibility.
 * There are no learning settings — the method is fixed (docs/PLAN.md). Do not add any.
 */
import { ChevronRight, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { A11Y_OPTIONS, Avatar, Button, buttonClasses, Card, Dialog, langAttrs, SegmentedControl, Sheet, Switch, Tag, TextField, useA11y, useToast } from '@/ui';
import { USING_SAMPLE_SERVICES } from '../composition';
import { useAccount, useActiveLang, useModelConnections, useSyncStatus } from '../hooks';
import { useAuth, useSync } from '../services';
import { LanguageSheet } from '../shell/LanguageSheet';
import { Page, Section } from '../shell/Page';

export default function Settings() {
  const { prefs, set } = useA11y();
  const { lang, info, setLang } = useActiveLang();
  const model = useModelConnections();
  const account = useAccount();
  const [langOpen, setLangOpen] = useState(false);

  return (
    <Page title="Settings" width="reading">
      <Section title="Language">
        <Card padding="none">
          <button type="button" onClick={() => setLangOpen(true)} aria-haspopup="dialog" className="flex min-h-18 w-full items-center gap-4 rounded-xl px-5 py-3 text-start hover:bg-sunken">
            <span className="min-w-0 flex-1">
              <span className="tl tl-sm block !leading-snug font-medium" {...langAttrs(lang)}>
                {info.endonym}
              </span>
              <span className="block text-sm text-muted">
                {info.name} · {info.variety}
              </span>
            </span>
            <span className="text-sm font-semibold text-primary-ink">Change</span>
            <ChevronRight className="size-5 text-muted" aria-hidden="true" />
          </button>
        </Card>
        <p className="mt-3 text-sm text-muted">{info.varietyNote}</p>
      </Section>

      <Section title="Model" description="The tutor is a model you choose. Your key is stored on this device only and is never synced.">
        <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink">{model.connected ? model.label : 'No model connected'}</p>
            <p className="text-sm text-muted">{model.connected ? 'Used for stories, conversation and Lens.' : 'Reviews, script practice and the dictionary work without one.'}</p>
          </div>
          <Link to="/connect" className={buttonClasses({ variant: model.connected ? 'secondary' : 'primary', size: 'md' })}>
            {model.connected ? 'Manage' : 'Connect a model'}
          </Link>
        </Card>
      </Section>

      <Section title="Account" description="Sign in to follow your progress from one device to the next.">
        <AccountCard account={account} />
      </Section>

      <Section title="Accessibility" description="These are the only settings. They apply everywhere, straight away.">
        <Card className="flex flex-col divide-y divide-line [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
          <SettingRow label="Text size" hint="Scales all text and controls.">
            <SegmentedControl
              label="Text size"
              value={prefs.textScale}
              onChange={(value) => set('textScale', value)}
              options={A11Y_OPTIONS.textScale.map((scale) => ({ value: scale, label: `${Math.round(scale * 100)}%`, ariaLabel: `${Math.round(scale * 100)} percent` }))}
            />
          </SettingRow>
          <SettingRow label="Appearance">
            <SegmentedControl
              label="Appearance"
              value={prefs.theme}
              onChange={(value) => set('theme', value)}
              options={[
                { value: 'system', label: 'Auto', icon: <Monitor className="size-4" />, ariaLabel: 'Follow this device' },
                { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
                { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
              ]}
            />
          </SettingRow>
          <Switch
            label="Higher contrast"
            description="Stronger text and outlines. When off, this follows your device."
            checked={prefs.contrast === 'high'}
            onChange={(on) => set('contrast', on ? 'high' : 'system')}
          />
          <Switch
            label="Reduce motion"
            description="Turns off movement and transitions. When off, this follows your device."
            checked={prefs.motion === 'reduced'}
            onChange={(on) => set('motion', on ? 'reduced' : 'system')}
          />
          <Switch label="Readable spacing" description="More room between letters, words and lines." checked={prefs.readableSpacing} onChange={(on) => set('readableSpacing', on)} />
          <SettingRow label="Speech speed" hint="How fast the tutor’s voice speaks.">
            <SegmentedControl
              label="Speech speed"
              value={prefs.speechRate}
              onChange={(value) => set('speechRate', value)}
              options={[
                { value: 0.75, label: 'Slower' },
                { value: 0.9, label: 'Slow' },
                { value: 1, label: 'Natural' },
              ]}
            />
          </SettingRow>
          <Switch
            label="Always show romanisation"
            description="Keeps pinyin or transliteration under every word instead of fading it out as you learn."
            checked={prefs.alwaysRomanize}
            onChange={(on) => set('alwaysRomanize', on)}
          />
          <Switch label="Captions for audio" description="Shows the words of everything the tutor says aloud." checked={prefs.captions} onChange={(on) => set('captions', on)} />
          <Switch label="Type instead of speaking" description="Never asks for the microphone. Speaking tasks accept typing." checked={prefs.noMic} onChange={(on) => set('noMic', on)} />
          <Switch label="Read instead of listening" description="Never requires audio. Listening tasks show their text." checked={prefs.noAudio} onChange={(on) => set('noAudio', on)} />
        </Card>
      </Section>

      {USING_SAMPLE_SERVICES ? (
        <p className="mt-10 text-sm text-subtle">
          <Tag tone="outline">Preview</Tag> <span className="ms-1.5">This build runs on sample data. Nothing you do here is saved.</span>
        </p>
      ) : null}

      <LanguageSheet
        open={langOpen}
        onClose={() => setLangOpen(false)}
        value={lang}
        onChange={(next) => {
          setLang(next);
          setLangOpen(false);
        }}
      />
    </Page>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
      <div className="min-w-0">
        <p className="font-medium text-ink">{label}</p>
        {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

function AccountCard({ account }: { account: ReturnType<typeof useAccount> }) {
  const auth = useAuth();
  const sync = useSync();
  const status = useSyncStatus();
  const { toast } = useToast();
  const [signInOpen, setSignInOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!account) {
    return (
      <>
        <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">Not signed in</p>
              <p className="text-sm text-muted">
                {status.pending > 0 ? `${status.pending} things learned on this device are waiting to be saved to an account.` : 'Everything you do is kept on this device until you sign in.'}
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => setSignInOpen(true)}>
            Sign in
          </Button>
        </Card>
        <Sheet
          open={signInOpen}
          onClose={() => setSignInOpen(false)}
          title="Sign in or create an account"
          description="An email and a password. We keep your learning history and nothing else — never your model key."
          footer={
            <>
              <Button variant="ghost" onClick={() => setSignInOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="sign-in-form" loading={busy}>
                Continue
              </Button>
            </>
          }
        >
          <form
            id="sign-in-form"
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!email.includes('@') || password.length < 8) {
                setError('Enter your email address and a password of at least 8 characters.');
                return;
              }
              setError(null);
              setBusy(true);
              auth
                .signIn(email, password)
                .then(() => {
                  setSignInOpen(false);
                  toast({ title: 'Signed in', description: 'Your progress now follows you.', tone: 'success' });
                })
                .catch(() => setError('That did not work. Check the email and password and try again.'))
                .finally(() => setBusy(false));
            }}
          >
            <TextField label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            <TextField
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              hint="At least 8 characters."
              error={error ?? undefined}
            />
          </form>
        </Sheet>
      </>
    );
  }

  const synced =
    status.state === 'syncing' ? 'Saving…' : status.state === 'offline' ? 'Offline — will save when you are back' : status.state === 'error' ? 'Could not save just now. It will try again.' : 'Up to date';

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={account.name} email={account.email} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-ink">{account.name ?? account.email}</p>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Tag tone={status.state === 'error' ? 'correction' : 'known'}>{synced}</Tag>
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void sync.syncNow()}>
            Sync now
          </Button>
        </div>
        <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4">
          <Button variant="ghost" onClick={() => void auth.signOut()}>
            Sign out
          </Button>
          <Button variant="caution" onClick={() => setConfirmDelete(true)}>
            Delete account…
          </Button>
        </div>
      </Card>
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete your account?"
        description="This removes your account and all learning history saved to it, on every device. It cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep my account
            </Button>
            <Button
              variant="caution"
              onClick={() => {
                void auth.deleteAccount().then(() => {
                  setConfirmDelete(false);
                  toast({ title: 'Account deleted', tone: 'info' });
                });
              }}
            >
              Delete everything
            </Button>
          </>
        }
      />
    </>
  );
}
