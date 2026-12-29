/**
 * Small hooks that connect screens to the services. Screens use these (or `useServices()`
 * directly) and never import another team's module.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { isLangCode, LANGUAGES } from '@/contracts/languages';
import type { Account, LangCode, LanguageInfo, ModelConnection, SpeechStatus, SyncStatus } from '@/contracts';
import { useA11yPref } from '@/ui';
import type { AudioState } from '@/ui';
import { profileSyncFor } from './features/settings/profile-sync';
import type { LangBinding } from './features/settings/profile-sync';
import { useServices } from './services';

/* ───────────────────────────── active language ───────────────────────────── */

const LANG_KEY = 'continuo.lang.v1';

function loadLang(): LangCode | null {
  try {
    const value = globalThis.localStorage?.getItem(LANG_KEY);
    return isLangCode(value) ? value : null;
  } catch {
    return null;
  }
}

interface LangStore {
  /** null until the learner has picked a language (onboarding). */
  chosen: LangCode | null;
  /** Set the language on this device only. Screens call `useActiveLang().setLang` instead. */
  choose: (lang: LangCode) => void;
  /** Forget the choice on this device (used when the learner removes their data from it). */
  clear: () => void;
}

/**
 * Which language is being learned, as kept on this device. This is the instant-on copy: it is
 * what the app opens with, signed in or not. The choice also lives on the synced profile
 * (`profile.set` key "activeLang") so that it follows the learner between devices —
 * `useActiveLang()` keeps the two in step (see features/settings/profile-sync.ts).
 */
export const useLangStore = create<LangStore>((set) => ({
  chosen: loadLang(),
  choose: (lang) => {
    try {
      globalThis.localStorage?.setItem(LANG_KEY, lang);
    } catch {
      // not persisted; still applies for this visit
    }
    set({ chosen: lang });
  },
  clear: () => {
    try {
      globalThis.localStorage?.removeItem(LANG_KEY);
    } catch {
      // nothing was stored
    }
    set({ chosen: null });
  },
}));

/** The language to show before one has been chosen (placeholders only). */
export const FALLBACK_LANG: LangCode = 'es';

const LANG_BINDING: LangBinding = {
  get: () => useLangStore.getState().chosen,
  apply: (lang) => useLangStore.getState().choose(lang),
};

/**
 * The language being learned and how to change it.
 *
 * `setLang` applies the choice on this device at once and writes it to the synced profile.
 * Until the profile has been read the local choice is used; after that the latest change —
 * made here or on another device — wins. Accessibility preferences follow the same rule and
 * are bridged by the same mechanism, which this hook keeps running wherever it is mounted.
 */
export function useActiveLang(): { lang: LangCode; info: LanguageInfo; hasChosen: boolean; setLang: (lang: LangCode) => void } {
  const services = useServices();
  const chosen = useLangStore((state) => state.chosen);
  const bridge = profileSyncFor(services, LANG_BINDING);
  useEffect(() => bridge.retain(), [bridge]);
  const lang = chosen ?? FALLBACK_LANG;
  return { lang, info: LANGUAGES[lang], hasChosen: chosen !== null, setLang: bridge.setLang };
}

/* ───────────────────────────── account, sync, model ───────────────────────────── */

/**
 * The signed-in account, or null. `undefined` while it is being looked up.
 *
 * Accounts exist only when the app is served by the learner's own server (`server.sync`). In
 * app-only hosting this is always null and the auth service is never called.
 */
export function useAccount(): Account | null | undefined {
  const { auth, server } = useServices();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  useEffect(() => {
    if (!server.sync) return;
    let live = true;
    void auth.current().then((value) => {
      if (live) setAccount(value);
    });
    const unsubscribe = auth.subscribe((value) => setAccount(value));
    return () => {
      live = false;
      unsubscribe();
    };
  }, [auth, server.sync]);
  return server.sync ? account : null;
}

const NO_SYNC: SyncStatus = { state: 'signed-out', pending: 0, lastSyncedAt: null };

/** Where this device stands against the learner's server. Without one, nothing is ever synced. */
export function useSyncStatus(): SyncStatus {
  const { sync, server } = useServices();
  const [status, setStatus] = useState<SyncStatus>(() => (server.sync ? sync.status() : NO_SYNC));
  useEffect(() => {
    if (!server.sync) return;
    setStatus(sync.status());
    return sync.subscribe((next) => setStatus(next));
  }, [sync, server.sync]);
  return server.sync ? status : NO_SYNC;
}

/**
 * Re-read the synced preferences (language, accessibility) from the event log — for use after
 * something replaced the log wholesale, such as importing a file.
 */
export function useProfileRefresh(): () => Promise<void> {
  const services = useServices();
  const bridge = profileSyncFor(services, LANG_BINDING);
  return useCallback(() => bridge.refresh(), [bridge]);
}

export interface ModelConnectionsState {
  connections: ModelConnection[];
  connected: boolean;
  label: string | null;
  loading: boolean;
  /** The saved connection in use, if any. */
  active: ModelConnection | null;
}

/** Saved model connections and whether one is active. Re-reads when the hub changes. */
export function useModelConnections(): ModelConnectionsState {
  const { models } = useServices();
  const [state, setState] = useState<ModelConnectionsState>({ connections: [], connected: false, label: null, loading: true, active: null });
  useEffect(() => {
    let live = true;
    const read = async () => {
      const [connections, active] = await Promise.all([models.list(), models.active()]);
      if (!live) return;
      setState({
        connections,
        connected: active !== null,
        label: active?.label ?? null,
        loading: false,
        active: active ? (connections.find((connection) => connection.id === active.connectionId) ?? null) : null,
      });
    };
    void read();
    const unsubscribe = models.subscribe(() => void read());
    return () => {
      live = false;
      unsubscribe();
    };
  }, [models]);
  return state;
}

/** What speech can do for a language right now (drives mic / audio affordances). */
export function useSpeechStatus(lang: LangCode): SpeechStatus | null {
  const { speech } = useServices();
  const [status, setStatus] = useState<SpeechStatus | null>(null);
  useEffect(() => {
    let live = true;
    void speech.status(lang).then((value) => {
      if (live) setStatus(value);
    });
    return () => {
      live = false;
    };
  }, [speech, lang]);
  return status;
}

/* ───────────────────────────── speaking ───────────────────────────── */

export interface SpeakController {
  /** State of the utterance identified by `key` (or of whatever is playing if no key is given). */
  stateOf: (key?: string) => AudioState;
  /** Character index being spoken in the active utterance — pass to TargetText's `speakingCharIndex`. */
  charIndex: number | null;
  activeKey: string | null;
  speak: (text: string, lang: LangCode, key?: string) => void;
  stop: () => void;
}

/**
 * Play tutor audio through the speech service, one utterance at a time, at the learner's
 * chosen speech rate. Give each AudioButton its own `key` so only that one shows "playing".
 */
export function useSpeak(): SpeakController {
  const { speech } = useServices();
  const rate = useA11yPref('speechRate');
  const [active, setActive] = useState<{ key: string; state: AudioState } | null>(null);
  const [charIndex, setCharIndex] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    speech.stop();
    setActive(null);
    setCharIndex(null);
  }, [speech]);

  useEffect(() => stop, [stop]);

  const speak = useCallback(
    (text: string, lang: LangCode, key = text) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setActive({ key, state: 'loading' });
      setCharIndex(null);
      speech
        .speak(text, {
          lang,
          rate,
          signal: controller.signal,
          onBoundary: (index) => {
            if (controller.signal.aborted) return;
            setActive({ key, state: 'playing' });
            setCharIndex(index);
          },
        })
        .catch(() => {
          // Stopped or unavailable: the button simply returns to idle. Screens that need to
          // tell the learner why should call the speech service themselves.
        })
        .finally(() => {
          if (abort.current === controller) {
            abort.current = null;
            setActive(null);
            setCharIndex(null);
          }
        });
    },
    [speech, rate],
  );

  return {
    stateOf: (key) => (active && (key === undefined || active.key === key) ? active.state : 'idle'),
    charIndex,
    activeKey: active?.key ?? null,
    speak,
    stop,
  };
}

/** Whether the browser is online. Offline, the packs-only activities still work. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('online', onChange);
      window.addEventListener('offline', onChange);
      return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
