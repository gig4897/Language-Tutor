/** What a connection test found, in plain words — or precisely what went wrong and what to do. */
import { Check, CircleHelp, Minus } from 'lucide-react';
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

export interface CapabilityLine {
  /** yes: it can · no: it was asked and cannot · unknown: the question got no answer — test again. */
  state: 'yes' | 'no' | 'unknown';
  text: string;
}

/**
 * What the model can do, as sentences a learner can act on. A check that got no answer (the
 * server dropped the request or took too long) is said to be unknown — never "cannot".
 */
export function describeCapabilities(capabilities: ModelCapabilities | undefined): CapabilityLine[] {
  if (!capabilities) return [];
  const unsure = new Set(capabilities.uncertain ?? []);
  const structured: CapabilityLine = capabilities.jsonSchema
    ? { state: 'yes', text: 'Gives well-formed answers, so stories, reviews and feedback arrive reliably.' }
    : capabilities.jsonMode
      ? { state: 'yes', text: 'Gives well-formed answers most of the time; the app checks each one and asks again when needed.' }
      : unsure.has('jsonSchema') || unsure.has('jsonMode')
        ? { state: 'unknown', text: 'Could not check whether it gives well-formed answers — it did not reply in time. Test again to find out. Until then the app checks each answer itself and falls back to the built-in material when one does not hold up.' }
        : { state: 'no', text: 'Only writes free text. The app will check and re-ask, so some activities will be slower or fall back to the built-in material.' };
  const vision: CapabilityLine = capabilities.vision
    ? { state: 'yes', text: 'Can read images, so the camera works with it.' }
    : unsure.has('vision')
      ? { state: 'unknown', text: 'Could not check whether it can read images — it did not reply in time. Test again before using the camera.' }
      : { state: 'no', text: 'Cannot read images. The camera needs a model that can; everything else works.' };
  const streaming: CapabilityLine = capabilities.streaming ? { state: 'yes', text: 'Replies appear as they are written.' } : { state: 'no', text: 'Replies arrive all at once, after a short wait.' };
  return [structured, vision, streaming];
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
        <li key={line.text} className="flex items-start gap-2 text-sm text-ink" data-capability={line.state}>
          <span aria-hidden="true" className={line.state === 'yes' ? 'mt-0.5 shrink-0 text-moss-ink' : line.state === 'unknown' ? 'mt-0.5 shrink-0 text-saffron-ink' : 'mt-0.5 shrink-0 text-muted'}>
            {line.state === 'yes' ? <Check className="size-4" strokeWidth={2.5} /> : line.state === 'unknown' ? <CircleHelp className="size-4" strokeWidth={2.5} /> : <Minus className="size-4" strokeWidth={2.5} />}
          </span>
          <span>
            <span className="sr-only">{line.state === 'yes' ? 'Yes: ' : line.state === 'unknown' ? 'Not checked: ' : 'No: '}</span>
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
