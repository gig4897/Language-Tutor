/**
 * Manual speech check for real devices. Mount on a hidden route:
 *
 *   const SpeechLab = lazy(() => import('@/speech/SpeechLab'));
 *   <SpeechLab modelHub={modelHub} tools={languageTools} />
 *
 * For each language: see what the hub decided, hear a sample through the automatic choice or a
 * specific provider, list the device's voices as ranked, and record → transcribe → compare.
 * Plain inline styles on purpose: it has no dependency on the design system.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { LANG_CODES, LANGUAGES } from '@/contracts/languages';
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { ModelHub } from '@/contracts/model';
import type { LanguageTools } from '@/contracts/services';
import type { IntelligibilityResult, ListeningSession, Transcript } from '@/contracts/speech';
import type { DeviceVoiceInfo } from './deviceTts';
import { createSpeechHub } from './hub';
import type { AppSpeechHub, DetailedSpeechStatus } from './hub';
import { checkIntelligibility, primeIntelligibility } from './intelligibility';

export const SPEECH_LAB_SAMPLES: Record<LangCode, string> = {
  zh: '你好，很高兴认识你。今天天气很好。',
  hi: 'नमस्ते, आपसे मिलकर खुशी हुई। आज मौसम बहुत अच्छा है।',
  es: 'Hola, mucho gusto en conocerte. Hoy hace muy buen tiempo.',
  ar: 'مرحبا، تشرفت بمعرفتك. الجو جميل اليوم.',
  fr: "Bonjour, ravi de vous rencontrer. Il fait très beau aujourd'hui.",
  bn: 'নমস্কার, আপনার সাথে দেখা হয়ে ভালো লাগলো। আজ আবহাওয়া খুব সুন্দর।',
  pt: 'Olá, muito prazer em conhecer você. Hoje o tempo está muito bom.',
};

export interface SpeechLabProps {
  modelHub: ModelHub;
  /** Reuse the app's hub; otherwise the lab makes its own. */
  hub?: AppSpeechHub;
  /** The app's language tools, for the comparison. A basic normaliser is used without them. */
  tools?: Pick<LanguageTools, 'normalize'>;
}

const BASIC_TOOLS: Pick<LanguageTools, 'normalize'> = {
  normalize: (_lang, text) => text.normalize('NFKC').toLowerCase(),
};

type Via = 'auto' | 'device' | 'provider';

const box: CSSProperties = {
  border: '1px solid #9994',
  borderRadius: 8,
  padding: 12,
  marginBottom: 12,
};
const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  alignItems: 'center',
  marginBottom: 8,
};
const button: CSSProperties = {
  padding: '8px 12px',
  borderRadius: 6,
  border: '1px solid #9997',
  background: 'transparent',
  font: 'inherit',
};
const mono: CSSProperties = {
  fontFamily: 'ui-monospace, monospace',
  fontSize: 13,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};

function describe(error: unknown): string {
  if (error instanceof SpeechError)
    return `${error.code}: ${error.message}${error.hint ? ` — ${error.hint}` : ''}`;
  return error instanceof Error ? error.message : String(error);
}

export function SpeechLab({ modelHub, hub: givenHub, tools = BASIC_TOOLS }: SpeechLabProps) {
  // The lab's own hub is made in an effect so it is disposed (and remade) cleanly.
  const [ownHub, setOwnHub] = useState<AppSpeechHub | null>(null);
  useEffect(() => {
    if (givenHub) return undefined;
    const created = createSpeechHub({ modelHub });
    setOwnHub(created);
    return () => {
      created.dispose();
      setOwnHub(null);
    };
  }, [givenHub, modelHub]);
  const hub = givenHub ?? ownHub;
  return hub ? <SpeechLabPanel hub={hub} tools={tools} /> : null;
}

function SpeechLabPanel({
  hub,
  tools,
}: {
  hub: AppSpeechHub;
  tools: Pick<LanguageTools, 'normalize'>;
}) {
  const [lang, setLang] = useState<LangCode>('es');
  const [text, setText] = useState(SPEECH_LAB_SAMPLES.es);
  const [rate, setRate] = useState(1);
  const [voice, setVoice] = useState(0);
  const [status, setStatus] = useState<DetailedSpeechStatus | null>(null);
  const [voices, setVoices] = useState<DeviceVoiceInfo[]>([]);
  const [providerVoices, setProviderVoices] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [interim, setInterim] = useState('');
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [result, setResult] = useState<IntelligibilityResult | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const session = useRef<ListeningSession | null>(null);

  const note = useCallback((line: string) => setLog((lines) => [line, ...lines].slice(0, 12)), []);

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, nextVoices, nextProviderVoices] = await Promise.all([
        hub.status(lang),
        hub.deviceVoices(lang),
        hub.providers.providerTts.voices(lang),
      ]);
      setStatus(nextStatus);
      setVoices(nextVoices);
      setProviderVoices(nextProviderVoices);
    } catch (error) {
      note(describe(error));
    }
  }, [hub, lang, note]);

  useEffect(() => {
    void refresh();
    return hub.subscribe(() => void refresh());
  }, [hub, refresh]);

  const pickLanguage = (next: LangCode) => {
    hub.stop();
    session.current?.cancel();
    setLang(next);
    setText(SPEECH_LAB_SAMPLES[next]);
    setVoice(0);
    setTranscript(null);
    setResult(null);
    setInterim('');
  };

  const speak = async (via: Via) => {
    setSpeaking(true);
    const options = { lang, rate, voice, onBoundary: undefined };
    const started = performance.now();
    try {
      if (via === 'device') await hub.providers.deviceTts.speak(text, options);
      else if (via === 'provider') await hub.providers.providerTts.speak(text, options);
      else await hub.speak(text, options);
      note(`spoke via ${via} in ${Math.round(performance.now() - started)} ms`);
    } catch (error) {
      note(describe(error));
    } finally {
      setSpeaking(false);
    }
  };

  const listen = async () => {
    setTranscript(null);
    setResult(null);
    setInterim('');
    try {
      const current = await hub.listen({ lang, onLevel: setLevel, onInterim: setInterim });
      session.current = current;
      setListening(true);
      await primeIntelligibility(lang);
      const heard = await current.done;
      setTranscript(heard);
      setResult(checkIntelligibility(tools, lang, text, heard.text));
    } catch (error) {
      note(describe(error));
    } finally {
      session.current = null;
      setListening(false);
      setLevel(0);
    }
  };

  const info = LANGUAGES[lang];

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: 16, lineHeight: 1.4 }}>
      <h1 style={{ fontSize: 22 }}>Speech lab</h1>

      <section style={box} aria-label="Language">
        <div style={row} role="group" aria-label="Language">
          {LANG_CODES.map((code) => (
            <button
              key={code}
              type="button"
              style={{ ...button, fontWeight: code === lang ? 700 : 400 }}
              aria-pressed={code === lang}
              onClick={() => pickLanguage(code)}
            >
              {LANGUAGES[code].name}
            </button>
          ))}
        </div>
        <div style={mono} data-testid="speech-status">
          {status
            ? [
                `speak: ${status.canSpeak ? `yes via ${status.ttsProvider} (${status.ttsQuality})` : 'no'}`,
                `voices reachable: ${status.voiceCount} (device ${voices.length}, provider ${providerVoices})`,
                `listen: ${status.canListen ? `yes via ${status.sttProvider}` : 'no — typing only'}`,
              ].join('\n')
            : 'checking…'}
        </div>
      </section>

      <section style={box} aria-label="Speak">
        <label style={{ display: 'block', marginBottom: 8 }}>
          Text to speak and to compare against
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            lang={info.bcp47}
            dir={info.dir}
            rows={3}
            style={{
              display: 'block',
              width: '100%',
              fontSize: 18,
              padding: 8,
              boxSizing: 'border-box',
            }}
          />
        </label>
        <div style={row}>
          <label>
            Speed{' '}
            <select value={rate} onChange={(event) => setRate(Number(event.target.value))}>
              {[0.6, 0.8, 1, 1.2].map((value) => (
                <option key={value} value={value}>
                  {value}×
                </option>
              ))}
            </select>
          </label>
          <label>
            Voice index{' '}
            <input
              type="number"
              min={0}
              max={12}
              value={voice}
              onChange={(event) => setVoice(Math.max(0, Number(event.target.value) || 0))}
              style={{ width: 56 }}
            />
          </label>
        </div>
        <div style={row}>
          <button type="button" style={button} onClick={() => void speak('auto')}>
            Speak (automatic)
          </button>
          <button type="button" style={button} onClick={() => void speak('device')}>
            Device voice
          </button>
          <button type="button" style={button} onClick={() => void speak('provider')}>
            Provider voice
          </button>
          <button type="button" style={button} onClick={() => hub.stop()} disabled={!speaking}>
            Stop
          </button>
        </div>
        <details>
          <summary>
            Device voices for {info.name}, best first ({voices.length})
          </summary>
          <ol style={mono}>
            {voices.map((item) => (
              <li key={item.voiceURI || item.name}>
                {item.name} · {item.lang} · {item.quality} · {item.local ? 'on device' : 'network'}
              </li>
            ))}
          </ol>
        </details>
      </section>

      <section style={box} aria-label="Listen">
        <div style={row}>
          <button type="button" style={button} onClick={() => void listen()} disabled={listening}>
            Record
          </button>
          <button
            type="button"
            style={button}
            onClick={() => void session.current?.stop()}
            disabled={!listening}
          >
            Stop and transcribe
          </button>
          <button
            type="button"
            style={button}
            onClick={() => session.current?.cancel()}
            disabled={!listening}
          >
            Cancel
          </button>
          <div
            role="meter"
            aria-label="Microphone level"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={Number(level.toFixed(2))}
            style={{
              flex: '1 1 120px',
              height: 10,
              borderRadius: 5,
              background: '#9993',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${Math.round(level * 100)}%`,
                height: '100%',
                background: 'currentColor',
              }}
            />
          </div>
        </div>
        {listening && <p>Listening… it stops by itself after a pause.</p>}
        {interim && (
          <p lang={info.bcp47} dir={info.dir}>
            {interim}
          </p>
        )}
        {transcript && (
          <div style={mono} data-testid="speech-transcript">
            <p lang={info.bcp47} dir={info.dir} style={{ fontSize: 18 }}>
              {transcript.text || '(nothing heard)'}
            </p>
            {[
              `spoke for ${Math.round(transcript.durationMs)} ms`,
              `pauses: ${transcript.pauseRatio === undefined ? 'n/a' : `${Math.round(transcript.pauseRatio * 100)}%`}`,
              `confidence: ${transcript.confidence === undefined ? 'n/a' : transcript.confidence.toFixed(2)}`,
              `word timings: ${transcript.words?.length ?? 0}`,
            ].join(' · ')}
          </div>
        )}
        {result && (
          <div data-testid="speech-intelligibility">
            <p>
              {result.understood
                ? 'The recogniser understood this.'
                : 'The recogniser did not catch all of it.'}{' '}
              ({Math.round(result.match * 100)}% of the words)
            </p>
            <p lang={info.bcp47} dir={info.dir} style={{ fontSize: 18 }}>
              {result.heard.map((item, index) => (
                <span
                  key={index}
                  style={{
                    marginInlineEnd: lang === 'zh' ? 2 : 8,
                    textDecoration: item.ok ? 'none' : 'underline wavy',
                    opacity: item.ok ? 1 : 0.6,
                  }}
                  title={item.ok ? 'heard' : 'not heard'}
                >
                  {item.token}
                </span>
              ))}
            </p>
          </div>
        )}
      </section>

      <section style={box} aria-label="Log">
        <div style={mono} aria-live="polite">
          {log.length > 0 ? log.join('\n') : 'Errors and timings appear here.'}
        </div>
      </section>
    </main>
  );
}

export default SpeechLab;
