/**
 * The learner's two answers about the browser's own speech service, shown in Settings under
 * "About and privacy" with a way to change them. This is a privacy control, not a learning
 * setting: it decides whether audio (or the tutor's text) may go to the browser's maker.
 */
import { useEffect, useState } from 'react';
import type { VendorSpeech } from '@/contracts';
import { Switch } from '@/ui';
import { useServices } from '../../services';

const ROWS: Array<{ kind: VendorSpeech; label: string; description: string }> = [
  {
    kind: 'listen',
    label: 'Use the browser’s speech recognition',
    description: 'When on, what you say is sent to your browser’s maker (Google for Chrome, Microsoft for Edge) to be turned into text. When off, you type — or a speech provider you connected transcribes it.',
  },
  {
    kind: 'speak',
    label: 'Use the browser’s online voices',
    description: 'When on, the tutor’s words may be sent to your browser’s maker to be read aloud, where this device has no voice of its own for a language. When off, you read instead.',
  },
];

const STATE_TEXT = { granted: 'You said yes.', denied: 'You said no.', unset: 'Not asked yet — you will be asked the first time it is needed.' } as const;

export function VendorSpeechSettings() {
  const { speech } = useServices();
  const [, refresh] = useState(0);
  // The answer can also change from an activity (the one-time question): stay in step with the hub.
  useEffect(() => speech.subscribe(() => refresh((n) => n + 1)), [speech]);

  if (typeof speech.vendorConsent !== 'function' || typeof speech.setVendorConsent !== 'function') return null;

  return (
    <div className="mt-4 border-t border-line pt-4" data-testid="vendor-speech-settings">
      <h3 className="font-sans text-base font-semibold text-ink">Your browser’s speech service</h3>
      <p className="mt-1 text-sm text-muted">Nothing is sent to it unless you say so here. Speech you record with a provider you connected is not affected.</p>
      <ul className="mt-3 flex flex-col gap-4">
        {ROWS.map(({ kind, label, description }) => {
          const state = speech.vendorConsent?.(kind) ?? 'unset';
          return (
            <li key={kind}>
              <Switch
                label={label}
                description={`${description} ${STATE_TEXT[state]}`}
                checked={state === 'granted'}
                onChange={(checked) => {
                  speech.setVendorConsent?.(kind, checked);
                  refresh((n) => n + 1);
                }}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
