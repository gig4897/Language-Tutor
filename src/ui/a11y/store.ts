import { create } from 'zustand';
import { DEFAULT_A11Y } from '@/contracts/learner';
import type { A11yPrefs } from '@/contracts';
import { sanitizeA11y } from './prefs';

export const A11Y_STORAGE_KEY = 'continuo.a11y.v1';

function load(): A11yPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(A11Y_STORAGE_KEY);
    return raw ? sanitizeA11y(JSON.parse(raw)) : { ...DEFAULT_A11Y };
  } catch {
    return { ...DEFAULT_A11Y };
  }
}

function save(prefs: A11yPrefs): void {
  try {
    globalThis.localStorage?.setItem(A11Y_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable (private mode, quota). The setting still applies for this visit.
  }
}

export interface A11yStore {
  prefs: A11yPrefs;
  /** Change one preference. Applies immediately and is saved on this device. */
  set: <K extends keyof A11yPrefs>(key: K, value: A11yPrefs[K]) => void;
  /** Replace several at once — e.g. when the synced profile arrives after sign-in. */
  replace: (prefs: Partial<A11yPrefs>) => void;
  reset: () => void;
}

/**
 * Accessibility preferences. Persisted in localStorage for now; the integration step bridges
 * it to the synced profile (`profile.set` key "a11y") by calling `replace()` when the profile
 * loads and subscribing to this store to append changes.
 */
export const useA11yStore = create<A11yStore>((set, get) => ({
  prefs: load(),
  set: (key, value) => {
    const prefs = sanitizeA11y({ ...get().prefs, [key]: value });
    save(prefs);
    set({ prefs });
  },
  replace: (partial) => {
    const prefs = sanitizeA11y({ ...get().prefs, ...partial });
    save(prefs);
    set({ prefs });
  },
  reset: () => {
    const prefs = { ...DEFAULT_A11Y };
    save(prefs);
    set({ prefs });
  },
}));

/** `const { prefs, set } = useA11y()` — the accessibility settings and their setter. */
export function useA11y(): A11yStore {
  return useA11yStore();
}

/** Select one preference without re-rendering on the others. */
export function useA11yPref<K extends keyof A11yPrefs>(key: K): A11yPrefs[K] {
  return useA11yStore((state) => state.prefs[key]);
}
