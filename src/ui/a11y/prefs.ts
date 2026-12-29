import { DEFAULT_A11Y } from '@/contracts/learner';
import type { A11yPrefs } from '@/contracts';

/** Allowed values per preference — also the option lists the Settings screen renders. */
export const A11Y_OPTIONS = {
  textScale: [1, 1.15, 1.3, 1.5],
  motion: ['system', 'reduced'],
  contrast: ['system', 'high'],
  theme: ['system', 'light', 'dark'],
  speechRate: [0.75, 0.9, 1],
} as const satisfies { [K in keyof A11yPrefs]?: ReadonlyArray<A11yPrefs[K]> };

const BOOLEAN_KEYS = ['readableSpacing', 'alwaysRomanize', 'noMic', 'noAudio', 'captions'] as const;

function pick<T>(allowed: ReadonlyArray<T>, value: unknown, fallback: T): T {
  return (allowed as ReadonlyArray<unknown>).includes(value) ? (value as T) : fallback;
}

/** Coerce anything (stored JSON, a synced profile value) into valid preferences. Never throws. */
export function sanitizeA11y(input: unknown): A11yPrefs {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: A11yPrefs = {
    ...DEFAULT_A11Y,
    textScale: pick(A11Y_OPTIONS.textScale, source.textScale, DEFAULT_A11Y.textScale),
    motion: pick(A11Y_OPTIONS.motion, source.motion, DEFAULT_A11Y.motion),
    contrast: pick(A11Y_OPTIONS.contrast, source.contrast, DEFAULT_A11Y.contrast),
    theme: pick(A11Y_OPTIONS.theme, source.theme, DEFAULT_A11Y.theme),
    speechRate: pick(A11Y_OPTIONS.speechRate, source.speechRate, DEFAULT_A11Y.speechRate),
  };
  for (const key of BOOLEAN_KEYS) {
    if (typeof source[key] === 'boolean') out[key] = source[key];
  }
  return out;
}

/** What the system itself asks for, read from media queries. */
export interface SystemPrefs {
  dark: boolean;
  moreContrast: boolean;
  reducedMotion: boolean;
}

/** The concrete modes after combining the learner's choice with the system's. */
export interface ResolvedA11y {
  theme: 'light' | 'dark';
  contrast: 'normal' | 'high';
  motion: 'full' | 'reduced';
}

export function resolveA11y(prefs: A11yPrefs, system: SystemPrefs): ResolvedA11y {
  return {
    theme: prefs.theme === 'system' ? (system.dark ? 'dark' : 'light') : prefs.theme,
    contrast: prefs.contrast === 'high' || system.moreContrast ? 'high' : 'normal',
    motion: prefs.motion === 'reduced' || system.reducedMotion ? 'reduced' : 'full',
  };
}

const QUERIES = {
  dark: '(prefers-color-scheme: dark)',
  moreContrast: '(prefers-contrast: more)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
} as const;

export function readSystemPrefs(win: Window | undefined = typeof window === 'undefined' ? undefined : window): SystemPrefs {
  const matches = (query: string) => (win?.matchMedia ? win.matchMedia(query).matches : false);
  return { dark: matches(QUERIES.dark), moreContrast: matches(QUERIES.moreContrast), reducedMotion: matches(QUERIES.reducedMotion) };
}

/** Call `listener` whenever a system preference changes. Returns an unsubscribe function. */
export function watchSystemPrefs(listener: () => void, win: Window | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!win?.matchMedia) return () => {};
  const lists = Object.values(QUERIES).map((query) => win.matchMedia(query));
  for (const list of lists) list.addEventListener?.('change', listener);
  return () => {
    for (const list of lists) list.removeEventListener?.('change', listener);
  };
}

/** Page colour per resolved mode, mirrored into <meta name="theme-color"> for the browser chrome. */
const THEME_COLOR: Record<string, string> = {
  'light-normal': '#fbf7f0',
  'dark-normal': '#171512',
  'light-high': '#ffffff',
  'dark-high': '#000000',
};

/**
 * Write the preferences onto <html> (data attributes + --text-scale). All styling keys off
 * these, so this one function is the whole "apply accessibility settings app-wide" step.
 */
export function applyA11y(prefs: A11yPrefs, root: HTMLElement = document.documentElement, system: SystemPrefs = readSystemPrefs()): ResolvedA11y {
  const resolved = resolveA11y(prefs, system);
  root.dataset.theme = resolved.theme;
  root.dataset.contrast = resolved.contrast;
  root.dataset.motion = resolved.motion;
  root.dataset.spacing = prefs.readableSpacing ? 'readable' : 'normal';
  root.dataset.romanize = prefs.alwaysRomanize ? 'always' : 'fade';
  root.style.setProperty('--text-scale', String(prefs.textScale));
  root.style.colorScheme = resolved.theme;
  const color = THEME_COLOR[`${resolved.theme}-${resolved.contrast}`];
  if (color) {
    for (const meta of Array.from(root.ownerDocument.querySelectorAll('meta[name="theme-color"]'))) {
      meta.setAttribute('content', color);
    }
  }
  return resolved;
}
