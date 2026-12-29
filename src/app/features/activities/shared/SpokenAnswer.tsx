/**
 * One spoken attempt — or a typed one. Speech never gates progress: "Type instead" is always
 * one tap away, and when there is no microphone the typing field is simply what is shown.
 *
 * Feedback is honest about what it is: whether a speech recogniser understood the learner
 * (`checkIntelligibility` from the speech module), never a score of how native they sound.
 */
import { CornerDownLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { IntelligibilityResult, LangCode, ListeningSession } from '@/contracts';
import { checkIntelligibility } from '@/speech';
import { Button, langAttrs, MicButton, TextField } from '@/ui';
import type { MicState } from '@/ui';
import { useServices } from '../../../services';
import { VendorSpeechQuestion } from '../../speech-consent/VendorSpeechQuestion';
import { useAbilities } from '../../stream/capabilities';

export type SpokenResult = ({ via: 'mic' } & IntelligibilityResult) | { via: 'typed'; text: string; correct: boolean; close: boolean; accentOnly: boolean } | { via: 'self' };

export interface SpokenAnswerProps {
  lang: LangCode;
  /** What the learner is trying to say or write; the first is the main form. */
  targets: string[];
  /** Called with each attempt. The parent decides whether to offer another go. */
  onResult: (result: SpokenResult) => void;
  /** Offer a plain "I said it" button with this label (shadowing, when nothing can listen). */
  selfReport?: string;
  /** Shown under the microphone when idle. */
  prompt?: string;
  /** Label of the typing field. */
  typeLabel?: string;
  /** Longest recording, ms. */
  maxMs?: number;
  className?: string;
}

function hintOf(error: unknown): string {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === 'string' && hint ? hint : 'That did not work. You can type your answer instead.';
}

export function SpokenAnswer({ lang, targets, onResult, selfReport, prompt, typeLabel = 'Type it', maxMs = 20_000, className }: SpokenAnswerProps) {
  const { speech, tools } = useServices();
  const abilities = useAbilities(lang);
  const micOk = abilities.canSpeak;
  const [typing, setTyping] = useState(false);
  const [state, setState] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [text, setText] = useState('');
  const session = useRef<ListeningSession | null>(null);
  const alive = useRef(true);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      session.current?.cancel();
      session.current = null;
    };
  }, []);

  const showTyping = typing || (!micOk && !selfReport);

  const start = async () => {
    setProblem(null);
    setState('listening');
    try {
      const listening = await speech.listen({ lang, hints: targets, maxMs, onLevel: (value) => alive.current && setLevel(value) });
      if (!alive.current) {
        listening.cancel();
        return;
      }
      session.current = listening;
      const transcript = await listening.done;
      session.current = null;
      if (!alive.current) return;
      setState('idle');
      setLevel(0);
      const target = targets[0] ?? '';
      // Any accepted form counts: take the one the recogniser's words fit best.
      const results = (targets.length > 0 ? targets : [target]).map((form) => checkIntelligibility(tools, lang, form, transcript.text));
      const best = results.reduce((a, b) => (b.match > a.match ? b : a));
      onResult({ via: 'mic', ...best });
    } catch (error) {
      session.current = null;
      if (!alive.current) return;
      setState('idle');
      setLevel(0);
      if ((error as { code?: unknown } | null)?.code === 'aborted') return;
      setProblem(hintOf(error));
      setTyping(true);
    }
  };

  const stop = () => {
    const listening = session.current;
    if (!listening) return;
    setState('processing');
    // `done` resolves with the same transcript; errors surface there.
    void listening.stop().catch(() => {});
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const given = text.trim();
    if (!given) {
      field.current?.focus();
      return;
    }
    onResult({ via: 'typed', text: given, ...tools.compare(lang, targets, given) });
  };

  return (
    <div className={className}>
      {problem ? (
        <p role="status" className="mb-3 text-sm text-muted">
          {problem}
        </p>
      ) : null}
      {/* A spoken answer is wanted, and the only way to hear it is the browser's own service: ask once. */}
      <VendorSpeechQuestion lang={lang} kind="listen" className="mb-3" />
      {showTyping ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <TextField
            ref={field}
            label={typeLabel}
            size="lg"
            value={text}
            onChange={(event) => setText(event.target.value)}
            lang={langAttrs(lang).lang}
            dir="auto"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            autoFocus={typing}
          />
          <div className="flex flex-wrap items-center justify-end gap-3">
            {micOk ? (
              <Button type="button" variant="ghost" onClick={() => setTyping(false)}>
                Use the microphone
              </Button>
            ) : null}
            <Button type="submit" variant="secondary" trailing={<CornerDownLeft className="size-4" aria-hidden="true" />}>
              Check
            </Button>
          </div>
        </form>
      ) : micOk ? (
        <MicButton state={state} level={level} onStart={() => void start()} onStop={stop} onTypeInstead={() => setTyping(true)} prompt={prompt} size="md" />
      ) : (
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-muted">{abilities.micReason ?? 'The microphone is not available here.'} Say it aloud anyway — it still counts.</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="ghost" onClick={() => setTyping(true)}>
              Type instead
            </Button>
            <Button variant="secondary" onClick={() => onResult({ via: 'self' })}>
              {selfReport}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
