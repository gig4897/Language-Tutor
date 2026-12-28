/** What a connection test found, in plain words — or precisely what went wrong and what to do. */
import { Check, Minus } from 'lucide-react';
import type { ConnectionTest, ModelCapabilities, ModelErrorCode } from '@/contracts';
import { Banner } from '@/ui';

const FAILURE_TITLE: Record<ModelErrorCode, string> = {
  auth: 'The key was not accepted',
  quota: 'The provider is holding this account back',
  network: 'It could not be reached',
  permission: 'Your browser blocked the connection',
  'model-not-found': 'That model was not found',
  'context-length': 'That was too much for this model',
  'bad-output': 'It answered, but not in a usable way',
  unsupported: 'This model cannot do that',
  refused: 'The model declined to answer',
  unavailable: 'The provider is having trouble right now',
  aborted: 'The test was stopped',
  unknown: 'Something went wrong',
};

export const failureTitle = (code: ModelErrorCode | undefined): string => FAILURE_TITLE[code ?? 'unknown'] ?? FAILURE_TITLE.unknown;

/** What the model can do, as sentences a learner can act on. */
export function describeCapabilities(capabilities: ModelCapabilities | undefined): Array<{ ok: boolean; text: string }> {
  if (!capabilities) return [];
  return [
    capabilities.jsonSchema
      ? { ok: true, text: 'Gives well-formed answers, so stories, reviews and feedback arrive reliably.' }
      : capabilities.jsonMode
        ? { ok: true, text: 'Gives well-formed answers most of the time; the app checks each one and asks again when needed.' }
        : { ok: false, text: 'Only writes free text. The app will check and re-ask, so some activities will be slower or fall back to the built-in material.' },
    capabilities.vision ? { ok: true, text: 'Can read images, so the camera works with it.' } : { ok: false, text: 'Cannot read images. The camera needs a model that can; everything else works.' },
    capabilities.streaming ? { ok: true, text: 'Replies appear as they are written.' } : { ok: false, text: 'Replies arrive all at once, after a short wait.' },
  ];
}

export function latencyWords(ms: number | undefined): string {
  if (ms === undefined) return 'It answered';
  const seconds = ms / 1000;
  const speed = seconds < 2 ? 'quick' : seconds < 6 ? 'fine for conversation' : 'slow — expect a wait before each reply';
  return `It answered in ${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s (${speed})`;
}

export function CapabilityList({ capabilities, className }: { capabilities: ModelCapabilities | undefined; className?: string }) {
  const lines = describeCapabilities(capabilities);
  if (lines.length === 0) return null;
  return (
    <ul className={className ?? 'mt-2 flex flex-col gap-1.5'}>
      {lines.map((line) => (
        <li key={line.text} className="flex items-start gap-2 text-sm text-ink">
          <span aria-hidden="true" className={line.ok ? 'mt-0.5 shrink-0 text-moss-ink' : 'mt-0.5 shrink-0 text-muted'}>
            {line.ok ? <Check className="size-4" strokeWidth={2.5} /> : <Minus className="size-4" strokeWidth={2.5} />}
          </span>
          <span>
            <span className="sr-only">{line.ok ? 'Yes: ' : 'No: '}</span>
            {line.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TestResult({ result, className }: { result: ConnectionTest; className?: string }) {
  if (result.ok) {
    return (
      <Banner tone="success" live className={className} title={latencyWords(result.latencyMs)}>
        <CapabilityList capabilities={result.capabilities} />
      </Banner>
    );
  }
  return (
    <Banner tone="correction" live className={className} title={failureTitle(result.error?.code)}>
      <p>{result.error?.hint ?? 'Check the address and the key, then try again.'}</p>
      {result.error?.message ? <p className="mt-1.5 text-xs text-muted">Details: {result.error.message}</p> : null}
    </Banner>
  );
}
