import { MotionConfig } from 'motion/react';
import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { applyA11y, readSystemPrefs, resolveA11y, watchSystemPrefs } from './prefs';
import type { ResolvedA11y } from './prefs';
import { A11Y_STORAGE_KEY, useA11yStore } from './store';
import { sanitizeA11y } from './prefs';

const ResolvedContext = createContext<ResolvedA11y>({ theme: 'light', contrast: 'normal', motion: 'full' });

/** The modes actually in effect (system + learner choice). Use for JS-driven motion or canvas colours. */
export function useResolvedA11y(): ResolvedA11y {
  return useContext(ResolvedContext);
}

/** Apply the stored preferences before the first render, so there is no flash of the wrong theme. */
export function bootA11y(): void {
  if (typeof document === 'undefined') return;
  applyA11y(useA11yStore.getState().prefs);
}

/**
 * Keeps <html> in step with the accessibility preferences and the system's own settings, and
 * tells the `motion` library to stand down when motion is reduced. Mount once, at the root.
 */
export function A11yProvider({ children }: { children: ReactNode }) {
  const prefs = useA11yStore((state) => state.prefs);
  const [system, setSystem] = useState(readSystemPrefs);

  useEffect(() => watchSystemPrefs(() => setSystem(readSystemPrefs())), []);

  // Another tab changed a setting: follow it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== A11Y_STORAGE_KEY || !event.newValue) return;
      try {
        useA11yStore.setState({ prefs: sanitizeA11y(JSON.parse(event.newValue)) });
      } catch {
        // ignore malformed values written by something else
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useLayoutEffect(() => {
    applyA11y(prefs, document.documentElement, system);
  }, [prefs, system]);

  const resolved = resolveA11y(prefs, system);
  return (
    <ResolvedContext.Provider value={resolved}>
      <MotionConfig reducedMotion={resolved.motion === 'reduced' ? 'always' : 'never'}>{children}</MotionConfig>
    </ResolvedContext.Provider>
  );
}
