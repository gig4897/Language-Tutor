import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyUpdate, dismissUpdate, registerServiceWorker, resetServiceWorkerForTests, useSwStore } from './register';

/** A minimal stand-in for the browser's service-worker objects. */
class FakeTarget {
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string) {
    this.listeners.get(type)?.forEach((listener) => listener());
  }
}
class FakeWorker extends FakeTarget {
  state = 'installing';
  postMessage = vi.fn();
  become(state: string) {
    this.state = state;
    this.emit('statechange');
  }
}
class FakeRegistration extends FakeTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  update = vi.fn(async () => {});
}
class FakeContainer extends FakeTarget {
  controller: object | null = null;
  registration = new FakeRegistration();
  register = vi.fn(async () => this.registration);
}

const asContainer = (c: FakeContainer) => c as unknown as ServiceWorkerContainer;

beforeEach(() => resetServiceWorkerForTests());
afterEach(() => vi.restoreAllMocks());

describe('service worker registration', () => {
  it('does nothing outside a production build unless forced', async () => {
    const container = new FakeContainer();
    expect(await registerServiceWorker({ container: asContainer(container) })).toBeNull();
    expect(container.register).not.toHaveBeenCalled();
  });

  it('first install: reports "ready offline" exactly once and never reloads', async () => {
    const container = new FakeContainer();
    const reload = vi.fn();
    const worker = new FakeWorker();
    container.registration.installing = worker;
    await registerServiceWorker({ container: asContainer(container), reload, force: true });
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    container.registration.emit('updatefound'); // the browser announces the same worker again
    worker.become('installed');
    expect(useSwStore.getState()).toEqual({ needRefresh: false, offlineReady: true });
    worker.become('activated');
    container.controller = {};
    container.emit('controllerchange'); // the new worker claims the page
    expect(reload).not.toHaveBeenCalled();
    expect(useSwStore.getState().needRefresh).toBe(false);
  });

  it('an update waits for the learner: prompt, then switch and reload only when accepted', async () => {
    const container = new FakeContainer();
    container.controller = {}; // this page is already controlled by an older version
    const reload = vi.fn();
    await registerServiceWorker({ container: asContainer(container), reload, force: true });
    const next = new FakeWorker();
    container.registration.installing = next;
    container.registration.emit('updatefound');
    next.become('installed');
    container.registration.installing = null;
    container.registration.waiting = next;
    expect(useSwStore.getState()).toEqual({ needRefresh: true, offlineReady: false });
    expect(next.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    applyUpdate();
    expect(next.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    container.emit('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('notices a version that was already waiting when the app opened, and "Later" hides the prompt', async () => {
    const container = new FakeContainer();
    container.controller = {};
    container.registration.waiting = new FakeWorker();
    await registerServiceWorker({ container: asContainer(container), force: true });
    expect(useSwStore.getState().needRefresh).toBe(true);
    dismissUpdate();
    expect(useSwStore.getState().needRefresh).toBe(false);
  });

  it('carries on quietly if registration fails', async () => {
    const container = new FakeContainer();
    container.register = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await registerServiceWorker({ container: asContainer(container), force: true })).toBeNull();
    expect(useSwStore.getState()).toEqual({ needRefresh: false, offlineReady: false });
  });
});
