/**
 * Record-and-transcribe for a speaking control, with every way it can go wrong turned into a
 * calm message and a way to carry on by typing. Speech never gates progress.
 *
 *   const mic = useListen(lang, { onTranscript: (t) => … });
 *   <MicButton state={mic.state} level={mic.level} onStart={mic.start} onStop={mic.stop}
 *              unavailable={!mic.available} unavailableReason={mic.unavailableReason ?? undefined} … />
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LangCode, ListeningSession, SpeechStatus, Transcript } from '@/contracts';
import { useA11yPref } from '@/ui';
import type { MicState } from '@/ui';
import { useServices } from '../../../services';
import { describeFailure, isAbort, micIsGone } from './failure';
import type { Failure } from './failure';

/** What speech can do for a language, kept up to date as voices load or the connection changes. */
export function useLiveSpeechStatus(lang: LangCode): SpeechStatus | null {
  const { speech } = useServices();
  const [status, setStatus] = useState<SpeechStatus | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => {
      speech
        .status(lang)
        .then((value) => {
          if (live) setStatus(value);
        })
        .catch(() => {
          if (live) setStatus({ canSpeak: false, canListen: false, ttsProvider: null, sttProvider: null, voiceCount: 0 });
        });
    };
    read();
    const unsubscribe = speech.subscribe(read);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [speech, lang]);
  return status;
}

export interface ListenOptions {
  /** Called with what was heard. An empty transcript is reported as a failure instead. */
  onTranscript: (transcript: Transcript) => void;
  /** Called just before recording starts (stop the tutor's voice so the microphone does not hear it). */
  onStart?: () => void;
  hints?: string[];
  maxMs?: number;
  silenceMs?: number;
}

export interface ListenController {
  state: MicState;
  level: number;
  /** Words heard so far, where the recogniser streams them. */
  interim: string;
  /** False when the microphone is off in settings, missing, or has failed for good. */
  available: boolean;
  /** Still finding out whether speech input exists here. */
  checking: boolean;
  unavailableReason: string | null;
  /** The only way to listen here is the browser's own service, and the learner has not been asked yet. */
  needsConsent: boolean;
  /** The last thing that went wrong, until the next attempt. */
  failure: Failure | null;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  dismissFailure: () => void;
}

const NOTHING_HEARD: Failure = { code: 'nothing-heard', title: 'Nothing was heard', message: 'Try once more a little closer to the microphone, or type it instead.' };

export function useListen(lang: LangCode, options: ListenOptions): ListenController {
  const { speech } = useServices();
  const noMic = useA11yPref('noMic');
  const status = useLiveSpeechStatus(lang);
  const [state, setState] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const [interim, setInterim] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  const session = useRef<ListeningSession | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Identifies the current attempt, so a late result from an abandoned one is ignored. */
  const attempt = useRef(0);
  const latest = useRef(options);
  latest.current = options;

  const settle = useCallback((id: number, outcome: { transcript?: Transcript; error?: unknown }) => {
    if (attempt.current !== id) return;
    attempt.current += 1;
    session.current = null;
    abort.current = null;
    setState('idle');
    setLevel(0);
    setInterim('');
    if (outcome.error !== undefined) {
      if (isAbort(outcome.error)) return;
      const described = describeFailure(outcome.error, { title: 'That recording could not be used', message: 'Try again, or type it instead.' });
      setFailure(described);
      if (micIsGone(described.code)) setGone(described.message);
      return;
    }
    const transcript = outcome.transcript;
    if (!transcript || !transcript.text.trim()) {
      setFailure(NOTHING_HEARD);
      return;
    }
    latest.current.onTranscript(transcript);
  }, []);

  const start = useCallback(() => {
    if (session.current || abort.current) return;
    const id = attempt.current;
    const controller = new AbortController();
    abort.current = controller;
    setFailure(null);
    setInterim('');
    setState('listening');
    latest.current.onStart?.();
    speech
      .listen({
        lang,
        hints: latest.current.hints,
        maxMs: latest.current.maxMs,
        silenceMs: latest.current.silenceMs,
        signal: controller.signal,
        onLevel: (value) => {
          if (attempt.current === id) setLevel(value);
        },
        onInterim: (text) => {
          if (attempt.current === id) setInterim(text);
        },
      })
      .then((opened) => {
        if (attempt.current !== id) {
          opened.cancel();
          return;
        }
        session.current = opened;
        // Silence or the time limit can end the turn without a tap.
        opened.done.then(
          (transcript) => settle(id, { transcript }),
          (error: unknown) => settle(id, { error }),
        );
      })
      .catch((error: unknown) => settle(id, { error }));
  }, [speech, lang, settle]);

  const stop = useCallback(() => {
    const open = session.current;
    if (!open) {
      // Still waiting for the microphone to open: treat the tap as "never mind".
      abort.current?.abort();
      attempt.current += 1;
      abort.current = null;
      setState('idle');
      setLevel(0);
      return;
    }
    const id = attempt.current;
    setState('processing');
    open.stop().then(
      (transcript) => settle(id, { transcript }),
      (error: unknown) => settle(id, { error }),
    );
  }, [settle]);

  const cancel = useCallback(() => {
    attempt.current += 1;
    abort.current?.abort();
    abort.current = null;
    try {
      session.current?.cancel();
    } catch {
      // already closed
    }
    session.current = null;
    setState('idle');
    setLevel(0);
    setInterim('');
  }, []);

  // Never leave the microphone open behind an unmounted screen.
  useEffect(() => cancel, [cancel]);

  const unavailableReason = noMic
    ? 'The microphone is off in your accessibility settings.'
    : gone
      ? gone
      : status && !status.canListen
        ? 'Speech input is not available here, so this one is typed.'
        : null;

  return {
    state,
    level,
    interim,
    available: !noMic && !gone && status?.canListen === true,
    checking: status === null && !noMic,
    unavailableReason,
    needsConsent: !noMic && !gone && status?.listenNeedsConsent === true,
    failure,
    start,
    stop,
    cancel,
    dismissFailure: useCallback(() => setFailure(null), []),
  };
}
