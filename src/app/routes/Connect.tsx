/**
 * /connect — PLACEHOLDER. The three ways to bring a model, on top of the ModelHub contract.
 * The real screen (wave 2) adds model pickers, saved connections and richer error hints.
 */
import { CircleCheck, KeyRound, LogIn, Server } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ConnectionTest, ProviderPreset } from '@/contracts';
import { Banner, Button, Card, cn, SegmentedControl, Tag, TextField, useToast } from '@/ui';
import { useModelHub } from '../services';
import { Page } from '../shell/Page';

type Way = 'signin' | 'key' | 'server';

const WAYS: Array<{ id: Way; title: string; body: string; icon: React.ReactNode }> = [
  { id: 'signin', title: 'Sign in with OpenRouter', body: 'One tap, no key to paste. Pick from hundreds of models.', icon: <LogIn className="size-5" /> },
  { id: 'key', title: 'Paste an API key', body: 'From Anthropic, OpenAI, Google, Mistral, Groq and others.', icon: <KeyRound className="size-5" /> },
  { id: 'server', title: 'Use my own server', body: 'Ollama, LM Studio or anything that speaks the OpenAI protocol.', icon: <Server className="size-5" /> },
];

export default function Connect() {
  const hub = useModelHub();
  const { toast } = useToast();
  const presets = useMemo(() => hub.presets(), [hub]);
  const [way, setWay] = useState<Way>('signin');
  const keyPresets = presets.filter((preset) => !preset.selfHosted && preset.auth === 'key');
  const serverPreset = presets.find((preset) => preset.selfHosted);
  const [presetId, setPresetId] = useState(keyPresets[0]?.id ?? '');
  const [secret, setSecret] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionTest | null>(null);

  const preset: ProviderPreset | undefined = way === 'server' ? serverPreset : way === 'key' ? keyPresets.find((p) => p.id === presetId) : presets.find((p) => p.auth === 'oauth-pkce');

  const draft = () => ({
    preset: preset?.id ?? 'custom',
    protocol: preset?.protocol ?? ('openai-compatible' as const),
    baseUrl: way === 'server' ? baseUrl.trim() : (preset?.baseUrl ?? ''),
    model: preset?.models[0] ?? '',
    label: preset?.name ?? 'My model',
    reach: 'public' as const,
  });

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await hub.test(draft(), secret || undefined));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Page
      title="Connect a model"
      width="reading"
      lead="The tutor is a model you bring. It stays yours: requests go straight from this device to it, and your key is never sent to us or synced."
    >
      <div role="radiogroup" aria-label="How to connect" className="flex flex-col gap-2.5">
        {WAYS.map((item) => {
          const selected = way === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setWay(item.id);
                setResult(null);
              }}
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

      <Card className="mt-6">
        {way === 'signin' ? (
          <>
            <h2 className="text-xl text-ink">Sign in with OpenRouter</h2>
            <p className="mt-1 text-muted">You will be taken to OpenRouter to approve this app, then brought straight back.</p>
            <Button className="mt-5" leading={<LogIn className="size-5" />} onClick={() => void hub.beginOAuth(preset?.id ?? 'openrouter').then(() => toast({ title: 'This is a preview', description: 'Sign-in arrives with the model harness.' }))}>
              Continue to OpenRouter
            </Button>
          </>
        ) : null}

        {way === 'key' ? (
          <>
            <h2 className="text-xl text-ink">Paste an API key</h2>
            {keyPresets.length > 1 ? (
              <SegmentedControl className="mt-4" label="Provider" value={presetId} onChange={setPresetId} options={keyPresets.map((p) => ({ value: p.id, label: p.name }))} />
            ) : null}
            <TextField
              wrapperClassName="mt-4"
              label={`${preset?.name ?? 'Provider'} API key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
              hint="Stored encrypted on this device. Never synced, never sent to us."
            />
          </>
        ) : null}

        {way === 'server' ? (
          <>
            <h2 className="text-xl text-ink">Use my own server</h2>
            <TextField
              wrapperClassName="mt-4"
              label="Server address"
              type="url"
              inputMode="url"
              placeholder="https://my-computer.tailnet.ts.net/v1"
              autoCapitalize="none"
              spellCheck={false}
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              hint="An HTTPS address works from your phone too. http://localhost works in a desktop browser on the same computer."
            />
            {serverPreset?.setup ? (
              <ol className="mt-4 flex list-decimal flex-col gap-1.5 ps-5 text-sm text-muted">
                {serverPreset.setup.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : null}
          </>
        ) : null}

        {way !== 'signin' ? (
          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="secondary" loading={testing} onClick={() => void test()}>
              Test the connection
            </Button>
            <Button
              disabled={!result?.ok}
              onClick={() =>
                void hub.save({ ...draft(), capabilities: result?.capabilities }, secret || undefined).then((saved) => toast({ title: 'Connected', description: saved.label, tone: 'success' }))
              }
            >
              Save
            </Button>
          </div>
        ) : null}

        {result ? (
          result.ok ? (
            <Banner tone="success" live className="mt-5" icon={<CircleCheck className="size-5" />} title={`It answered${result.latencyMs ? ` in ${(result.latencyMs / 1000).toFixed(1)} s` : ''}`}>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Tag tone={result.capabilities?.jsonSchema ? 'known' : 'neutral'}>{result.capabilities?.jsonSchema ? 'structured answers' : 'plain answers only'}</Tag>
                <Tag tone={result.capabilities?.vision ? 'known' : 'neutral'}>{result.capabilities?.vision ? 'can see images (Lens)' : 'no image input'}</Tag>
                <Tag tone={result.capabilities?.streaming ? 'known' : 'neutral'}>{result.capabilities?.streaming ? 'streams replies' : 'no streaming'}</Tag>
              </div>
            </Banner>
          ) : (
            <Banner tone="correction" live className="mt-5" title="It did not answer">
              {result.error?.hint ?? result.error?.message ?? 'Check the address and key, then try again.'}
            </Banner>
          )
        ) : null}
      </Card>
    </Page>
  );
}
