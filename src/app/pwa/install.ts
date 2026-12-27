/**
 * Install coaching. The rule is restraint: never on the first visit, never in the middle of
 * something, never again for a month after "Not now", and never once installed.
 *
 *   Android / desktop Chromium — we hold the browser's own install prompt and offer it ourselves.
 *   iPhone / iPad              — there is no prompt; we show how: Share → Add to Home Screen.
 */
import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallPlatform = 'prompt' | 'ios' | 'none';

const STORAGE_KEY = 'continuo.install.v1';
const SESSION_KEY = 'continuo.install.session';
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_VISITS = 2;

interface InstallRecord {
  visits: number;
  dismissedAt: number | null;
  installedAt: number | null;
}

function readRecord(): InstallRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<InstallRecord>) : {};
    return { visits: Number(parsed.visits) || 0, dismissedAt: parsed.dismissedAt ?? null, installedAt: parsed.installedAt ?? null };
  } catch {
    return { visits: 0, dismissedAt: null, installedAt: null };
  }
}

function writeRecord(record: InstallRecord): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore: coaching is best-effort
  }
}

/** iPhone, iPod, or an iPad (which reports itself as a Mac with a touch screen). */
export function isIos(userAgent: string, maxTouchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function isStandalone(win: Window = window): boolean {
  return Boolean(win.matchMedia?.('(display-mode: standalone)').matches) || (win.navigator as { standalone?: boolean }).standalone === true;
}

/** Pure decision: is this a considerate moment to offer installing? */
export function shouldOffer(input: { platform: InstallPlatform; installed: boolean; visits: number; dismissedAt: number | null; now: number }): boolean {
  if (input.platform === 'none' || input.installed) return false;
  if (input.visits < MIN_VISITS) return false;
  if (input.dismissedAt !== null && input.now - input.dismissedAt < SNOOZE_MS) return false;
  return true;
}

interface InstallStore {
  platform: InstallPlatform;
  installed: boolean;
  /** The coach is on screen. */
  visible: boolean;
  /** The iOS how-to sheet is open. */
  guideOpen: boolean;
}

export const useInstallStore = create<InstallStore>(() => ({ platform: 'none', installed: false, visible: false, guideOpen: false }));

let deferred: BeforeInstallPromptEvent | null = null;
let started = false;

/** Start listening for the browser's install signals. Safe to call more than once. */
export function initInstall(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  const record = readRecord();
  try {
    if (!sessionStorage.getItem(SESSION_KEY)) {
      sessionStorage.setItem(SESSION_KEY, '1');
      record.visits += 1;
      writeRecord(record);
    }
  } catch {
    // ignore
  }

  const installed = isStandalone();
  const ios = isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  useInstallStore.setState({ installed, platform: !installed && ios ? 'ios' : 'none' });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // keep the browser's own banner back; we choose the moment
    deferred = event as BeforeInstallPromptEvent;
    useInstallStore.setState({ platform: 'prompt' });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    writeRecord({ ...readRecord(), installedAt: Date.now() });
    useInstallStore.setState({ installed: true, visible: false, guideOpen: false, platform: 'none' });
  });
}

/**
 * Offer installing, if this is a considerate moment. Call it at a natural pause — after an
 * activity is finished, never during one. Returns whether the coach was shown.
 */
export function nudgeInstall(now: number = Date.now()): boolean {
  const { platform, installed, visible } = useInstallStore.getState();
  if (visible) return true;
  const record = readRecord();
  if (!shouldOffer({ platform, installed, visits: record.visits, dismissedAt: record.dismissedAt, now })) return false;
  useInstallStore.setState({ visible: true });
  return true;
}

/** "Not now": hide the coach and leave the learner alone for a month. */
export function dismissInstall(now: number = Date.now()): void {
  writeRecord({ ...readRecord(), dismissedAt: now });
  useInstallStore.setState({ visible: false, guideOpen: false });
}

/** Run the browser's install prompt (Chromium), or open the how-to (iOS). */
export async function acceptInstall(): Promise<'accepted' | 'dismissed' | 'guide' | 'unavailable'> {
  const { platform } = useInstallStore.getState();
  if (platform === 'ios') {
    useInstallStore.setState({ guideOpen: true });
    return 'guide';
  }
  if (!deferred) return 'unavailable';
  const event = deferred;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'dismissed') dismissInstall();
  else useInstallStore.setState({ visible: false });
  return outcome;
}

export function closeInstallGuide(): void {
  useInstallStore.setState({ guideOpen: false });
}
