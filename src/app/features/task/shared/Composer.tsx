/**
 * The learner's turn: speak or type — both always there, the microphone never required.
 *
 * Speaking records, shows what was heard, and lets the learner fix it before it is sent, so a
 * recogniser's mistake is never held against them. If speech fails, the field is one tap away
 * and nothing that was said is lost.
 */
import { ArrowUp, Mic, RotateCcw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode, Transcript } from '@/contracts';
import { Banner, Button, IconButton, langAttrs, MicButton, TextField } from '@/ui';
import { VendorSpeechQuestion } from '../../speech-consent/VendorSpeechQuestion';
import { useListen } from './useListen';

export interface SpokenTiming {
  durationMs: number;
  pauseRatio?: number;
}

export interface ComposerMessage {
  text: string;
  via: 'spoke' | 'typed';
  /** Present when the words came from the microphone. */
  speech?: SpokenTiming;
}

export interface ComposerProps {
  lang: LangCode;
  /** Start on the microphone when it can be used ('speak'), or on the keyboard. */
  prefer?: 'speak' | 'type';
  /** Sending is on hold (the reply is still arriving). Typing ahead stays possible. */
  busy?: boolean;
  busyReason?: string;
  /** Name of the text field for assistive tech. Defaults to "Your reply in <language>". */
  label?: string;
  placeholder?: string;
  sendLabel?: string;
  /** A longer answer: a taller field where Enter makes a new line. */
  multiline?: boolean;
  /** Words likely to be said, to help the recogniser. */
  hints?: string[];
  maxMs?: number;
  /** A message handed back to be edited (after a cancel or "Edit"). Change `nonce` to hand back another. */
  restore?: (ComposerMessage & { nonce: number }) | null;
  onSend: (message: ComposerMessage) => void;
  /** The learner did something (for active-time tracking). */
  onActivity?: () => void;
  /** Recording is about to start: silence the tutor's voice. */
  onListenStart?: () => void;
  autoFocus?: boolean;
}

export function Composer({
  lang,
  prefer = 'speak',
  busy = false,
  busyReason = 'Wait for the reply',
  label,
  placeholder,
  sendLabel = 'Send',
  multiline = false,
  hints,
  maxMs,
  restore,
  onSend,
  onActivity,
  onListenStart,
  autoFocus = false,
}: ComposerProps) {
  const name = LANGUAGES[lang].name;
  const attrs = langAttrs(lang);
  const noteId = useId();
  const [text, setText] = useState('');
  /** The learner's own choice of mode; null follows `prefer` and what the device can do. */
  const [chosen, setChosen] = useState<'speak' | 'type' | null>(null);
  const [heard, setHeard] = useState<SpokenTiming | null>(null);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const focusNext = useRef(false);

  const mic = useListen(lang, {
    hints,
    maxMs,
    onStart: onListenStart,
    onTranscript: (transcript: Transcript) => {
      setText(transcript.text.trim());
      setHeard({ durationMs: transcript.durationMs, ...(typeof transcript.pauseRatio === 'number' ? { pauseRatio: transcript.pauseRatio } : {}) });
      setChosen('type');
      focusNext.current = true;
      onActivity?.();
    },
  });

  const mode: 'speak' | 'type' = chosen ?? (prefer === 'speak' && mic.available ? 'speak' : 'type');
  const settling = chosen === null && prefer === 'speak' && mic.checking;

  // A message handed back for editing.
  const restoreNonce = restore?.nonce;
  useEffect(() => {
    if (!restore) return;
    setText(restore.text);
    setHeard(restore.speech ?? null);
    setChosen('type');
    focusNext.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the nonce: the same object may be re-created each render
  }, [restoreNonce]);

  useEffect(() => {
    if (mode === 'type' && focusNext.current) {
      focusNext.current = false;
      field.current?.focus({ preventScroll: true });
    }
  });

  const canSend = text.trim().length > 0 && !busy;

  const send = () => {
    const value = text.trim();
    if (!value || busy) return;
    onSend({ text: value, via: heard ? 'spoke' : 'typed', ...(heard ? { speech: heard } : {}) });
    setText('');
    // After a spoken turn go back to the microphone; after a typed one stay on the keyboard.
    if (heard && mic.available) setChosen(null);
    else focusNext.current = true;
    setHeard(null);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (multiline && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send();
    }
  };

  const failure = mic.failure ? (
    <Banner tone="info" title={mic.failure.title} live onDismiss={mic.dismissFailure}>
      {mic.failure.message}
    </Banner>
  ) : null;

  if (settling) return <div className="min-h-40" aria-busy="true" />;

  if (mode === 'speak') {
    return (
      <div className="flex flex-col items-stretch gap-3">
        <MicButton
          size="md"
          state={mic.state}
          level={mic.level}
          prompt={busy ? busyReason : 'Tap to speak'}
          onStart={() => {
            if (busy) return;
            onActivity?.();
            mic.start();
          }}
          onStop={mic.stop}
          onTypeInstead={() => {
            mic.cancel();
            mic.dismissFailure();
            setChosen('type');
            focusNext.current = true;
          }}
          unavailable={!mic.available}
          unavailableReason={mic.unavailableReason ?? undefined}
        />
        {mic.interim ? (
          <p className="tl tl-sm text-center text-muted" {...attrs} aria-hidden="true">
            {mic.interim}
          </p>
        ) : null}
        {failure}
      </div>
    );
  }

  const fieldLabel = label ?? `Your reply in ${name}`;
  const shared = {
    ref: field,
    label: fieldLabel,
    hideLabel: true,
    value: text,
    placeholder: placeholder ?? `Type in ${name}`,
    lang: attrs.lang,
    dir: 'auto' as const,
    autoCapitalize: 'sentences',
    autoComplete: 'off',
    autoCorrect: 'off',
    spellCheck: false,
    'aria-describedby': heard ? noteId : undefined,
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {/* The microphone is wanted here, and the only way to it is the browser's own service: ask once. */}
      {prefer === 'speak' ? <VendorSpeechQuestion lang={lang} kind="listen" onAnswered={(granted) => (granted ? undefined : field.current?.focus({ preventScroll: true }))} /> : null}
      {heard ? (
        <p id={noteId} className="text-sm text-muted">
          This is what was heard. Change anything that is not what you said, then send it.
        </p>
      ) : null}
      {multiline ? (
        <TextField
          {...shared}
          multiline
          rows={4}
          autoFocus={autoFocus}
          onChange={(event) => {
            setText(event.target.value);
            onActivity?.();
          }}
          onKeyDown={onKeyDown}
          className="tl tl-sm"
        />
      ) : (
        <TextField
          {...shared}
          size="lg"
          autoFocus={autoFocus}
          enterKeyHint="send"
          onChange={(event) => {
            setText(event.target.value);
            onActivity?.();
          }}
          trailing={<IconButton type="submit" size="sm" variant="primary" label={busy ? busyReason : sendLabel} icon={<ArrowUp className="size-5" />} disabled={!canSend} className="-me-1.5" />}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {mic.available ? (
          <Button
            variant="ghost"
            size="sm"
            leading={heard ? <RotateCcw className="size-4" /> : <Mic className="size-4" />}
            onClick={() => {
              setText('');
              setHeard(null);
              setChosen('speak');
            }}
          >
            {heard ? 'Say it again' : 'Speak instead'}
          </Button>
        ) : prefer === 'speak' && mic.unavailableReason && !mic.needsConsent ? (
          <p className="min-w-0 flex-1 text-sm text-muted">{mic.unavailableReason}</p>
        ) : null}
        {multiline ? (
          <Button type="submit" className="ms-auto max-w-full" disabled={!canSend}>
            {sendLabel}
          </Button>
        ) : null}
      </div>
      {failure}
    </form>
  );
}
