/**
 * The ways to bring a model: this server's own model (when the app is served by the learner's
 * server and it has one), one-tap OpenRouter sign-in, a pasted key, or the learner's own model
 * server. Every path tests before it saves and says precisely what to do when a test fails.
 */
import { Check, Copy, ExternalLink, Eye, EyeOff, HardDrive, KeyRound, LogIn, Server } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ConnectionTest, ModelConnection, ProviderPreset } from '@/contracts';
import { Banner, Button, Card, Chip, cn, IconButton, SegmentedControl, TextField } from '@/ui';
import { modelFailure } from '../account/format';
import { SignInSheet } from '../account/SignInSheet';
import { useAccount, useActiveLang } from '../../hooks';
import { useServices } from '../../services';
import { BoardLine } from '../models/BoardLine';
import { stepText, testConnection, useProbeRun, wasStopped } from './probe-run';
import { failureTitle, TestResult } from './TestResult';

export type Way = 'server-model' | 'signin' | 'key' | 'own';

/** Remembered across the OpenRouter redirect: where to go once the sign-in has finished. */
export const RETURN_KEY = 'continuo.connect.return';

const shortName = (preset: ProviderPreset): string => preset.name.replace(/\s*\(.*\)$/, '');

export interface AddConnectionProps {
  /** A connection was saved and made the active one. */
  onSaved: (connection: ModelConnection) => void;
  /** Path to return to after an OpenRouter sign-in (default: the connect screen). */
  returnTo?: string;
  className?: string;
}

export function AddConnection({ onSaved, returnTo, className }: AddConnectionProps) {
  const { models: hub, server } = useServices();
  const presets = useMemo(() => hub.presets(), [hub]);
  const oauthPreset = presets.find((preset) => preset.auth === 'oauth-pkce');
  // A provider that refuses web pages is offered only where something passes its requests on.
  const keyPresets = presets.filter((preset) => !preset.selfHosted && preset.auth === 'key' && (!preset.needsRelay || server.relays?.includes(preset.id)));
  const ownPresets = presets.filter((preset) => preset.selfHosted);

  const ways = useMemo(() => {
    const list: Array<{ id: Way; title: string; body: string; icon: ReactNode }> = [];
    if (server.model) list.push({ id: 'server-model', title: 'This server’s model', body: 'The model your own server passes requests to. No key, nothing to set up.', icon: <HardDrive className="size-5" /> });
    if (oauthPreset) list.push({ id: 'signin', title: 'Sign in with OpenRouter', body: 'One tap, no key to paste. Choose from hundreds of models and pay as you go.', icon: <LogIn className="size-5" /> });
    if (keyPresets.length > 0) list.push({ id: 'key', title: 'Paste a key', body: `From ${keyPresets.slice(0, 3).map(shortName).join(', ')}${keyPresets.length > 3 ? ' and others' : ''}.`, icon: <KeyRound className="size-5" /> });
    if (ownPresets.length > 0) list.push({ id: 'own', title: 'My own model server', body: 'Ollama, LM Studio or anything that speaks the OpenAI protocol, on a computer you run.', icon: <Server className="size-5" /> });
    return list;
  }, [server.model, oauthPreset, keyPresets, ownPresets]);

  const [way, setWay] = useState<Way | null>(null);
  const current = way ?? ways[0]?.id ?? null;

  return (
    <div className={className}>
      <div role="radiogroup" aria-label="How to connect" className="flex flex-col gap-2.5">
        {ways.map((item) => {
          const selected = current === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setWay(item.id)}
              className={cn(
                'flex min-h-18 items-center gap-4 rounded-xl border px-4 py-3.5 text-start transition-[background-color,border-color] duration-150 ease-soft',
                selected ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong',
              )}
            >
              <span aria-hidden="true" className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-full', selected ? 'bg-primary text-on-primary' : 'bg-sunken text-muted')}>
                {item.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">{item.title}</span>
                <span className="block text-sm text-muted">{item.body}</span>
              </span>
            </button>
          );
        })}
      </div>

      <Card className="mt-4">
        {current === 'server-model' ? <ServerModelPath onSaved={onSaved} /> : null}
        {current === 'signin' && oauthPreset ? <SignInPath preset={oauthPreset} returnTo={returnTo} /> : null}
        {current === 'key' ? <KeyPath presets={keyPresets} onSaved={onSaved} /> : null}
        {current === 'own' ? <OwnServerPath presets={ownPresets} onSaved={onSaved} /> : null}
      </Card>
    </div>
  );
}

/* ───────────────────────────── OpenRouter sign-in ───────────────────────────── */

function SignInPath({ preset, returnTo }: { preset: ProviderPreset; returnTo?: string }) {
  const { models: hub } = useServices();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof modelFailure> | null>(null);

  const begin = async () => {
    setBusy(true);
    setFailure(null);
    try {
      if (returnTo) sessionStorage.setItem(RETURN_KEY, returnTo);
      else sessionStorage.removeItem(RETURN_KEY);
    } catch {
      // without it the sign-in simply returns to this screen
    }
    try {
      await hub.beginOAuth(preset.id); // leaves the page; comes back at /connect/callback
    } catch (error) {
      setFailure(modelFailure(error));
      setBusy(false);
      return;
    }
    // If the browser did not navigate (a blocked redirect), stop the spinner after a moment.
    setTimeout(() => setBusy(false), 4000);
  };

  return (
    <>
      <h3 className="text-xl text-ink">Sign in with OpenRouter</h3>
      <p className="mt-1 text-muted">
        You will be taken to OpenRouter to approve this app, then brought straight back. OpenRouter gives this device its own key; it is stored encrypted here and nowhere else.
      </p>
      <Button className="mt-5" loading={busy} leading={<LogIn className="size-5" />} onClick={() => void begin()}>
        Continue to OpenRouter
      </Button>
      <p className="mt-3 text-sm text-muted">OpenRouter is a separate company and charges for the models you use. Some of its models are free.</p>
      {failure ? (
        <Banner tone="correction" live className="mt-4" title={failureTitle(failure.code)}>
          {failure.hint}
        </Banner>
      ) : null}
    </>
  );
}

/* ───────────────────────────── the shared test-then-save form ───────────────────────────── */

interface EndpointFormProps {
  preset: ProviderPreset;
  /** Fixed address (key providers, this server's model) or the starting value of an editable one. */
  baseUrl: string;
  editableUrl?: boolean;
  keyMode: 'required' | 'optional' | 'none';
  /** Label to save the connection under; the hub suggests one when absent. */
  label?: (model: string) => string;
  keyHint?: ReactNode;
  onSaved: (connection: ModelConnection) => void;
}

type FormResult = { kind: 'test'; test: ConnectionTest } | { kind: 'choose'; count: number };

function EndpointForm({ preset, baseUrl, editableUrl = false, keyMode, label, keyHint, onSaved }: EndpointFormProps) {
  const { models: hub } = useServices();
  const { lang, hasChosen } = useActiveLang();
  const listId = useId();
  const [typedUrl, setUrl] = useState(baseUrl);
  const [account, setAccount] = useState('');
  // The id on its own, or found in whatever was pasted (a dashboard address holds it too).
  const accountId = preset.account ? (new RegExp(`(?<![0-9a-z])${preset.account.pattern}(?![0-9a-z])`, 'i').exec(account)?.[0]?.toLowerCase() ?? '') : '';
  const url = preset.account ? typedUrl.replace('{account}', accountId) : typedUrl;
  const [secret, setSecret] = useState('');
  const [reveal, setReveal] = useState(false);
  const [model, setModel] = useState(preset.models[0] ?? '');
  const [listed, setListed] = useState<string[]>([]);
  const probe = useProbeRun();
  const testing = probe.running;
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<FormResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // A different provider or server type starts a fresh form.
  useEffect(() => {
    setUrl(baseUrl);
    setAccount('');
    setModel(preset.models[0] ?? '');
    setListed([]);
    setResult(null);
    setProblem(null);
  }, [preset.id, baseUrl, preset.models]);

  const choices = useMemo(() => [...new Set([...listed, ...preset.models])], [listed, preset.models]);
  const draftFor = (chosen: string) => ({
    preset: preset.id,
    protocol: preset.protocol,
    baseUrl: url.trim(),
    model: chosen.trim(),
    label: chosen.trim() && label ? label(chosen.trim()) : '',
    reach: 'public' as const,
  });

  const test = async (chosen: string = model) => {
    if (preset.account && !accountId) {
      setProblem(account.trim() ? `That does not look like an account ID: ${preset.account.hint}` : 'Enter your account ID first.');
      return;
    }
    if (keyMode === 'required' && !secret.trim()) {
      setProblem('Paste your key first.');
      return;
    }
    if (!url.trim()) {
      setProblem('Enter the address of your model server.');
      return;
    }
    setProblem(null);
    setResult(null);
    try {
      await probe.start(async (run) => {
        let outcome = await testConnection(hub, draftFor(chosen), secret.trim() || undefined, run);
        if (outcome.models?.length) setListed(outcome.models);
        // No model chosen yet: the endpoint answered with what it serves. That is progress, not a failure.
        if (!outcome.ok && !chosen.trim() && outcome.error?.code === 'model-not-found' && outcome.models?.length) {
          const only = outcome.models.length === 1 ? outcome.models[0] : undefined;
          if (!only) {
            setResult({ kind: 'choose', count: outcome.models.length });
            return;
          }
          setModel(only);
          outcome = await testConnection(hub, draftFor(only), secret.trim() || undefined, run);
        }
        // Stopped by the learner: there is nothing to report, and nothing was saved.
        if (run.signal?.aborted || wasStopped(outcome)) return;
        setResult({ kind: 'test', test: outcome });
      });
    } catch (error) {
      setResult({ kind: 'test', test: { ok: false, error: modelFailure(error) } });
    }
  };

  const save = async () => {
    if (result?.kind !== 'test' || !result.test.ok) return;
    setSaving(true);
    setProblem(null);
    try {
      const saved = await hub.save({ ...draftFor(model), capabilities: result.test.capabilities }, secret.trim() || undefined);
      await hub.setActive(saved.id);
      setSecret('');
      setResult(null);
      onSaved(saved);
    } catch (error) {
      setProblem(`${modelFailure(error).hint} Nothing was saved.`);
    } finally {
      setSaving(false);
    }
  };

  const edited = () => {
    setResult(null);
    setProblem(null);
  };
  const passed = result?.kind === 'test' && result.test.ok;

  return (
    <form
      className="mt-4 flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (testing || saving) return;
        if (passed) void save();
        else void test();
      }}
    >
      {editableUrl ? (
        <TextField
          label="Server address"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://my-computer.my-tailnet.ts.net/v1"
          value={typedUrl}
          onChange={(event) => {
            setUrl(event.target.value);
            setListed([]);
            edited();
          }}
          hint="An https:// address works from your phone too. http://localhost only works in a browser on the same computer."
        />
      ) : null}

      {preset.account ? (
        <TextField
          label={preset.account.label}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={account}
          onChange={(event) => {
            setAccount(event.target.value);
            setListed([]);
            edited();
          }}
          hint={preset.account.hint}
        />
      ) : null}

      {keyMode !== 'none' ? (
        <TextField
          label={keyMode === 'optional' ? 'Key (only if your server needs one)' : preset.account ? `${shortName(preset)} token` : `${shortName(preset)} key`}
          type={reveal ? 'text' : 'password'}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={secret}
          onChange={(event) => {
            setSecret(event.target.value);
            edited();
          }}
          hint={keyHint ?? 'Stored encrypted on this device only. It is never synced and never sent anywhere but to this provider.'}
          trailing={
            <IconButton
              size="sm"
              tooltip={false}
              label={reveal ? 'Hide key' : 'Show key'}
              aria-pressed={reveal}
              icon={reveal ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              onClick={() => setReveal((value) => !value)}
            />
          }
        />
      ) : null}

      <div>
        <TextField
          label="Model"
          list={listId}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={choices.length > 0 ? 'Choose or type a model name' : 'Leave empty to see what the server offers'}
          value={model}
          onChange={(event) => {
            setModel(event.target.value);
            edited();
          }}
          hint={
            listed.length > 0
              ? `${listed.length} ${listed.length === 1 ? 'model is' : 'models are'} available at this address. Larger models are usually better tutors.`
              : preset.models.length > 0
                ? 'A sensible default is filled in. Testing lists everything your key can use.'
                : 'Test the connection to list the models this server offers.'
          }
        />
        <datalist id={listId}>
          {choices.map((id) => (
            <option key={id} value={id} />
          ))}
        </datalist>
        {/* What the published results say about the model named above. Advice only. */}
        {hasChosen && model.trim() ? <BoardLine className="mt-2" model={model} lang={lang} /> : null}
        {listed.length > 1 && listed.length <= 14 ? (
          <div role="group" aria-label="Models at this address" className="mt-3 flex flex-wrap gap-2">
            {listed.map((id) => (
              <Chip
                key={id}
                selected={model === id}
                onClick={() => {
                  setModel(id);
                  edited();
                }}
              >
                {id}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-terra-ink">
          {problem}
        </p>
      ) : null}

      {result?.kind === 'choose' ? (
        <Banner tone="info" live title="Connected — now choose a model">
          The server answered and offers {result.count} models. Pick one above, then test it.
        </Banner>
      ) : null}
      {result?.kind === 'test' ? <TestResult result={result.test} /> : null}

      <div className="flex flex-wrap gap-3">
        <Button type={passed ? 'button' : 'submit'} variant={passed ? 'secondary' : 'primary'} loading={testing} disabled={saving} onClick={passed ? () => void test() : undefined}>
          {passed ? 'Test again' : 'Test the connection'}
        </Button>
        {passed ? (
          <Button type="submit" loading={saving}>
            Save and use this model
          </Button>
        ) : null}
        {testing ? (
          <Button variant="ghost" onClick={probe.stop}>
            Stop the test
          </Button>
        ) : null}
      </div>
      {testing ? (
        <p className="text-sm text-muted" role="status">
          {stepText(probe.step)}
        </p>
      ) : null}
    </form>
  );
}

/* ───────────────────────────── paste a key ───────────────────────────── */

function KeyPath({ presets, onSaved }: { presets: ProviderPreset[]; onSaved: (connection: ModelConnection) => void }) {
  const { server } = useServices();
  const [presetId, setPresetId] = useState(presets[0]?.id ?? '');
  const preset = presets.find((candidate) => candidate.id === presetId) ?? presets[0];
  if (!preset) return null;
  return (
    <>
      <h3 className="text-xl text-ink">Paste a key</h3>
      <div role="radiogroup" aria-label="Provider" className="mt-3 flex flex-wrap gap-2">
        {presets.map((candidate) => {
          const selected = candidate.id === preset.id;
          return (
            <button
              key={candidate.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setPresetId(candidate.id)}
              className={cn(
                'tap-area inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-[background-color,border-color,color] duration-150 ease-soft',
                selected ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line-strong text-ink hover:bg-sunken',
              )}
            >
              {selected ? <Check className="-ms-0.5 size-4" aria-hidden="true" strokeWidth={2.5} /> : null}
              {shortName(candidate)}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-muted">
        {preset.blurb}{' '}
        {preset.keyUrl ? (
          <a href={preset.keyUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-primary-ink underline underline-offset-4">
            {preset.setup ? `Open ${shortName(preset)}` : `Get a key from ${shortName(preset)}`}
            <ExternalLink className="size-3.5" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
      </p>
      {preset.setup ? (
        <ol aria-label={`Getting a token from ${shortName(preset)}`} className="mt-4 flex list-decimal flex-col gap-2 ps-5 text-sm leading-relaxed text-ink marker:font-semibold marker:text-muted">
          {preset.setup.map((step) => (
            <li key={step} className="ps-1">
              {step}
            </li>
          ))}
        </ol>
      ) : null}
      <EndpointForm
        preset={preset}
        baseUrl={preset.baseUrl}
        keyMode="required"
        keyHint={
          preset.needsRelay
            ? `Stored encrypted on this device only, never synced. ${shortName(preset)} does not accept requests from a web page, so ${server.available ? 'your server' : 'this site'} passes each one on with this token and keeps no copy.`
            : undefined
        }
        onSaved={onSaved}
      />
    </>
  );
}

/* ───────────────────────────── my own model server ───────────────────────────── */

function OwnServerPath({ presets, onSaved }: { presets: ProviderPreset[]; onSaved: (connection: ModelConnection) => void }) {
  const [presetId, setPresetId] = useState(presets[0]?.id ?? '');
  const preset = presets.find((candidate) => candidate.id === presetId) ?? presets[0];
  if (!preset) return null;
  const tabName = (candidate: ProviderPreset) => (candidate.id === 'custom' ? 'Other' : shortName(candidate));
  return (
    <>
      <h3 className="text-xl text-ink">My own model server</h3>
      <p className="mt-1 text-muted">
        The model runs on a computer you own; this app only talks to it. Serve it over HTTPS — Tailscale Serve is the simplest way — and it works from your phone as well.
      </p>
      {presets.length > 1 ? (
        <SegmentedControl className="mt-4" label="Kind of server" fullWidth value={preset.id} onChange={setPresetId} options={presets.map((candidate) => ({ value: candidate.id, label: tabName(candidate) }))} />
      ) : null}
      <SetupSteps preset={preset} />
      <EndpointForm
        preset={preset}
        baseUrl={preset.baseUrl}
        editableUrl
        keyMode={preset.auth === 'optional-key' || preset.auth === 'key' ? 'optional' : 'none'}
        keyHint="Stored encrypted on this device only. It is never synced and only ever sent to your server."
        onSaved={onSaved}
      />
    </>
  );
}

/** The app's own address, which a model server must be told to accept requests from. */
export function OriginToCopy({ className }: { className?: string }) {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false); // the address is selectable, so it can still be copied by hand
    }
  };
  return (
    <div className={cn('rounded-lg bg-sunken p-4', className)}>
      <p className="text-sm font-medium text-ink">This app’s address</p>
      <p className="mt-0.5 text-sm text-muted">Your model server only answers apps it has been told about. This is the address to add to its allowed origins.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 basis-48 rounded-md border border-line bg-raised px-3 py-2.5 text-sm break-all text-ink select-all">{origin}</code>
        <Button variant="secondary" size="sm" leading={copied ? <Check className="size-4" /> : <Copy className="size-4" />} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <span className="sr-only" role="status">
          {copied ? 'Address copied' : ''}
        </span>
      </div>
    </div>
  );
}

function SetupSteps({ preset }: { preset: ProviderPreset }) {
  if (!preset.setup?.length) return null;
  return (
    <details className="group mt-4 rounded-lg border border-line" open>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-medium text-ink [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-muted transition-transform duration-150 group-open:rotate-90" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Setting up {shortName(preset) === 'Custom' ? 'your server' : shortName(preset)}, step by step
      </summary>
      <div className="px-4 pb-4">
        <OriginToCopy />
        <ol className="mt-4 flex list-decimal flex-col gap-3.5 ps-5 text-sm leading-relaxed text-ink marker:font-semibold marker:text-muted">
          {preset.setup.map((step) => (
            <li key={step} className="ps-1 [overflow-wrap:anywhere]">
              {step}
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

/* ───────────────────────────── this server's model ───────────────────────────── */

const SERVER_MODEL_PRESET_ID = 'custom';

function ServerModelPath({ onSaved }: { onSaved: (connection: ModelConnection) => void }) {
  const { models: hub } = useServices();
  const account = useAccount();
  const [signIn, setSignIn] = useState(false);
  const preset = useMemo<ProviderPreset>(() => {
    const custom = hub.presets().find((candidate) => candidate.id === SERVER_MODEL_PRESET_ID);
    return {
      id: SERVER_MODEL_PRESET_ID,
      name: 'This server',
      protocol: 'openai-compatible',
      baseUrl: '',
      auth: 'none',
      blurb: '',
      selfHosted: true,
      ...custom,
      models: [],
      setup: undefined,
    };
  }, [hub]);
  const baseUrl = `${typeof window === 'undefined' ? '' : window.location.origin}/api/model/v1`;

  return (
    <>
      <h3 className="text-xl text-ink">This server’s model</h3>
      <p className="mt-1 text-muted">
        This app is served by your own server, and that server can pass requests on to the model it was set up with. Nothing leaves your network, and there is no key to paste.
      </p>
      {account === undefined ? null : account === null ? (
        <>
          <Banner tone="info" className="mt-4" title="Sign in to this server first">
            The server only passes requests on for people who are signed in to it.
          </Banner>
          <Button className="mt-4" onClick={() => setSignIn(true)}>
            Sign in
          </Button>
          <SignInSheet open={signIn} mode="signin" onClose={() => setSignIn(false)} />
        </>
      ) : (
        <EndpointForm preset={preset} baseUrl={baseUrl} keyMode="none" label={(model) => `${model} on this server`} onSaved={onSaved} />
      )}
    </>
  );
}
