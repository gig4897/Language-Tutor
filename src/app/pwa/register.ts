/**
 * Service-worker registration and update flow, written against the plain browser API (no
 * workbox-window), so it has no dependencies and can be tested with a fake container.
 *
 *   first install  → `offlineReady` (the app shell is cached; say so once)
 *   later versions → `needRefresh`  (a new worker is installed and WAITING; offer to switch)
 *   applyUpdate()  → tells the waiting worker to take over, then reloads once it has.
 *
 * The app never reloads on its own: the learner may be in the middle of a sentence.
 */
import { create } from 'zustand';

export interface SwState {
  needRefresh: boolean;
  offlineReady: boolean;
}

export const useSwStore = create<SwState>(() => ({ needRefresh: false, offlineReady: false }));

const UPDATE_CHECK_MS = 60 * 60 * 1000;

let registration: ServiceWorkerRegistration | null = null;
let reloading = false;

export interface RegisterOptions {
  url?: string;
  /** Injected in tests. */
  container?: ServiceWorkerContainer;
  reload?: () => void;
  /** Register even outside a production build (tests). */
  force?: boolean;
}

/** Register the service worker once. Does nothing in development or where unsupported. */
export async function registerServiceWorker(options: RegisterOptions = {}): Promise<ServiceWorkerRegistration | null> {
  const container = options.container ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  if (!container) return null;
  if (!options.force && !import.meta.env.PROD) return null;
  if (registration) return registration;

  const reload = options.reload ?? (() => window.location.reload());
  // Only a page that was already controlled can be "updated"; otherwise this is a first install.
  const wasControlled = Boolean(container.controller);

  container.addEventListener('controllerchange', () => {
    if (!reloading) return; // first install claiming the page: nothing to do
    reload();
  });

  let reg: ServiceWorkerRegistration;
  try {
    reg = await container.register(options.url ?? '/sw.js', { scope: '/' });
  } catch {
    return null; // offline on first visit, or blocked: the app still works online
  }
  // Some embedded browsers and automation tools stub `register` and resolve with nothing.
  if (!reg) return null;
  registration = reg;

  const watched = new WeakSet<ServiceWorker>();
  const watch = (worker: ServiceWorker | null) => {
    if (!worker || watched.has(worker)) return; // `updatefound` also fires for the worker we already saw
    watched.add(worker);
    let reported = false;
    const onState = () => {
      if (worker.state !== 'installed' || reported) return;
      reported = true;
      useSwStore.setState(wasControlled ? { needRefresh: true } : { offlineReady: true });
    };
    worker.addEventListener('statechange', onState);
    onState();
  };

  if (reg.waiting && wasControlled) useSwStore.setState({ needRefresh: true });
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));

  // Installed apps are rarely reloaded, so look for a new version now and then.
  if (typeof window !== 'undefined') {
    window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') void reg.update().catch(() => {});
    }, UPDATE_CHECK_MS);
  }
  return reg;
}

/** Switch to the waiting version. The page reloads when the new worker has taken over. */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting) {
    useSwStore.setState({ needRefresh: false });
    return;
  }
  reloading = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export function dismissUpdate(): void {
  useSwStore.setState({ needRefresh: false });
}

export function acknowledgeOfflineReady(): void {
  useSwStore.setState({ offlineReady: false });
}

/** Test helper: forget the registration between tests. */
export function resetServiceWorkerForTests(): void {
  registration = null;
  reloading = false;
  useSwStore.setState({ needRefresh: false, offlineReady: false });
}
