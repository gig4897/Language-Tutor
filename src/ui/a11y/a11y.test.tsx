import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { A11yProvider, useResolvedA11y } from './A11yProvider';
import { applyA11y, resolveA11y, sanitizeA11y } from './prefs';
import { A11Y_STORAGE_KEY, useA11yStore } from './store';

const SYSTEM = { dark: false, moreContrast: false, reducedMotion: false };

beforeEach(() => {
  localStorage.clear();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  const root = document.documentElement;
  for (const key of Object.keys(root.dataset)) delete root.dataset[key];
  root.removeAttribute('style');
});
afterEach(cleanup);

describe('sanitizeA11y', () => {
  it('returns the defaults for anything that is not preferences', () => {
    expect(sanitizeA11y(null)).toEqual(DEFAULT_A11Y);
    expect(sanitizeA11y('nonsense')).toEqual(DEFAULT_A11Y);
    expect(sanitizeA11y({})).toEqual(DEFAULT_A11Y);
  });

  it('keeps valid values and drops invalid ones, field by field', () => {
    const prefs = sanitizeA11y({ textScale: 1.3, theme: 'dark', contrast: 'purple', motion: 'reduced', speechRate: 2, readableSpacing: true, noMic: 'yes', extra: 1 });
    expect(prefs).toEqual({ ...DEFAULT_A11Y, textScale: 1.3, theme: 'dark', motion: 'reduced', readableSpacing: true });
    expect('extra' in prefs).toBe(false);
  });
});

describe('resolveA11y', () => {
  it('follows the system when set to "system"', () => {
    expect(resolveA11y(DEFAULT_A11Y, SYSTEM)).toEqual({ theme: 'light', contrast: 'normal', motion: 'full' });
    expect(resolveA11y(DEFAULT_A11Y, { dark: true, moreContrast: true, reducedMotion: true })).toEqual({ theme: 'dark', contrast: 'high', motion: 'reduced' });
  });

  it('lets the learner override the system — and never turns off what the system asked for', () => {
    expect(resolveA11y({ ...DEFAULT_A11Y, theme: 'light' }, { ...SYSTEM, dark: true }).theme).toBe('light');
    expect(resolveA11y({ ...DEFAULT_A11Y, theme: 'dark' }, SYSTEM).theme).toBe('dark');
    expect(resolveA11y({ ...DEFAULT_A11Y, contrast: 'high' }, SYSTEM).contrast).toBe('high');
    expect(resolveA11y({ ...DEFAULT_A11Y, motion: 'reduced' }, SYSTEM).motion).toBe('reduced');
    // 'system' with reduced motion requested by the device stays reduced
    expect(resolveA11y({ ...DEFAULT_A11Y, motion: 'system' }, { ...SYSTEM, reducedMotion: true }).motion).toBe('reduced');
  });
});

describe('applyA11y', () => {
  it('writes every preference onto the root element', () => {
    const root = document.createElement('html');
    document.implementation.createHTMLDocument().adoptNode(root);
    const resolved = applyA11y({ ...DEFAULT_A11Y, textScale: 1.5, theme: 'dark', contrast: 'high', motion: 'reduced', readableSpacing: true, alwaysRomanize: true }, root, SYSTEM);
    expect(resolved).toEqual({ theme: 'dark', contrast: 'high', motion: 'reduced' });
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.contrast).toBe('high');
    expect(root.dataset.motion).toBe('reduced');
    expect(root.dataset.spacing).toBe('readable');
    expect(root.dataset.romanize).toBe('always');
    expect(root.style.getPropertyValue('--text-scale')).toBe('1.5');
  });

  it('writes the defaults too, so styles never depend on a missing attribute', () => {
    applyA11y(DEFAULT_A11Y, document.documentElement, SYSTEM);
    const { dataset, style } = document.documentElement;
    expect(dataset).toMatchObject({ theme: 'light', contrast: 'normal', motion: 'full', spacing: 'normal', romanize: 'fade' });
    expect(style.getPropertyValue('--text-scale')).toBe('1');
  });

  it('keeps the browser chrome colour in step with the theme', () => {
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#FBF7F0');
    document.head.appendChild(meta);
    applyA11y({ ...DEFAULT_A11Y, theme: 'dark' }, document.documentElement, SYSTEM);
    expect(meta.getAttribute('content')).toBe('#171512');
    applyA11y({ ...DEFAULT_A11Y, theme: 'dark', contrast: 'high' }, document.documentElement, SYSTEM);
    expect(meta.getAttribute('content')).toBe('#000000');
    meta.remove();
  });
});

describe('the store and provider', () => {
  it('persists changes on this device and rejects invalid values', () => {
    act(() => useA11yStore.getState().set('textScale', 1.3));
    expect(useA11yStore.getState().prefs.textScale).toBe(1.3);
    expect(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY)!).textScale).toBe(1.3);
    // @ts-expect-error — an invalid value falls back to the default instead of being stored
    act(() => useA11yStore.getState().set('textScale', 9));
    expect(useA11yStore.getState().prefs.textScale).toBe(1);
    act(() => useA11yStore.getState().replace({ noAudio: true, captions: false }));
    expect(useA11yStore.getState().prefs).toMatchObject({ noAudio: true, captions: false });
    act(() => useA11yStore.getState().reset());
    expect(useA11yStore.getState().prefs).toEqual(DEFAULT_A11Y);
  });

  it('applies preferences app-wide as they change, and exposes the resolved modes', () => {
    let seen: ReturnType<typeof useResolvedA11y> | null = null;
    function Probe() {
      seen = useResolvedA11y();
      return null;
    }
    render(
      <A11yProvider>
        <Probe />
      </A11yProvider>,
    );
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('light');
    expect(root.style.getPropertyValue('--text-scale')).toBe('1');

    act(() => useA11yStore.getState().set('theme', 'dark'));
    act(() => useA11yStore.getState().set('textScale', 1.15));
    act(() => useA11yStore.getState().set('contrast', 'high'));
    act(() => useA11yStore.getState().set('readableSpacing', true));
    act(() => useA11yStore.getState().set('motion', 'reduced'));
    expect(root.dataset).toMatchObject({ theme: 'dark', contrast: 'high', spacing: 'readable', motion: 'reduced' });
    expect(root.style.getPropertyValue('--text-scale')).toBe('1.15');
    expect(seen).toEqual({ theme: 'dark', contrast: 'high', motion: 'reduced' });
  });

  it('follows a change made in another tab', () => {
    render(<A11yProvider>{null}</A11yProvider>);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: A11Y_STORAGE_KEY, newValue: JSON.stringify({ ...DEFAULT_A11Y, theme: 'dark' }) }));
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
