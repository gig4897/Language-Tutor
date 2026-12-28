import { useSyncExternalStore } from 'react';

/** The design system's `desk:` breakpoint (900 px), for the few things CSS cannot decide. */
const QUERY = '(min-width: 56.25rem)';

function subscribe(listener: () => void): () => void {
  const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  media?.addEventListener?.('change', listener);
  return () => media?.removeEventListener?.('change', listener);
}

function matches(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY).matches : false;
}

/** True from 900 px up, where screens have room for a second column. */
export function useIsDesk(): boolean {
  return useSyncExternalStore(subscribe, matches, () => false);
}
