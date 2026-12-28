/**
 * What the learner can do right now, told truthfully to the engine and to the renderers.
 *
 * Mind the direction of the words: the speech hub says whether the APP can speak and listen;
 * the engine asks whether the LEARNER can listen and speak.
 *
 *   learner can listen  = the app has a voice for the language   and  "no audio" is off
 *   learner can speak   = the app can transcribe the language    and  "no microphone" is off
 */
import { useEffect, useMemo, useState } from 'react';
import type { LangCode, SpeechStatus } from '@/contracts';
import { useA11yPref } from '@/ui';
import { useModelConnections } from '../../hooks';
import { useServices } from '../../services';
import type { Capabilities } from './controller';

export interface LearnerAbilities extends Capabilities {
  /** False until the model list and the speech status have been read once. */
  ready: boolean;
  /** Distinct voices for the language (perception drills want at least two). */
  voiceCount: number;
  /** The label of the active model connection, if any. */
  modelLabel: string | null;
  /** Why the microphone cannot be used, in plain words (null when it can). */
  micReason: string | null;
}

/** Speech status for a language, kept current as voices load or the connection changes. */
export function useLiveSpeechStatus(lang: LangCode): SpeechStatus | null {
  const { speech } = useServices();
  const [entry, setEntry] = useState<{ lang: LangCode; status: SpeechStatus } | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => {
      speech
        .status(lang)
        .then((status) => {
          if (live) setEntry({ lang, status });
        })
        .catch(() => {
          if (live) setEntry({ lang, status: { canSpeak: false, canListen: false, ttsProvider: null, sttProvider: null, voiceCount: 0, ttsQuality: null } });
        });
    };
    read();
    const unsubscribe = speech.subscribe(read);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [speech, lang]);
  return entry && entry.lang === lang ? entry.status : null;
}

export function useAbilities(lang: LangCode): LearnerAbilities {
  const { connected, label, loading } = useModelConnections();
  const status = useLiveSpeechStatus(lang);
  const noMic = useA11yPref('noMic');
  const noAudio = useA11yPref('noAudio');
  return useMemo(
    () => ({
      hasModel: connected,
      canListen: Boolean(status?.canSpeak) && !noAudio,
      canSpeak: Boolean(status?.canListen) && !noMic,
      ready: !loading && status !== null,
      voiceCount: status?.voiceCount ?? 0,
      modelLabel: label,
      micReason: noMic ? 'The microphone is off in your accessibility settings.' : status && !status.canListen ? 'Speech input is not available on this device yet.' : null,
    }),
    [connected, label, loading, status, noMic, noAudio],
  );
}
