/**
 * WCAG 2.2 contrast for every text/background pair the design system uses, computed from the
 * token values in tokens.css itself — so the numbers in the README cannot drift from the CSS.
 *
 *   AA text 4.5:1 · AA graphics / control outlines 3:1 · high-contrast sets: text 7:1 (AAA).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block for ${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  const out: Record<string, string> = {};
  for (const match of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[match[1]!] = match[2]!;
  return out;
}

const light = block(':root');
const SETS: Record<string, Record<string, string>> = {
  light,
  dark: { ...light, ...block(":root[data-theme='dark']") },
  'high-contrast light': { ...light, ...block(":root[data-contrast='high']") },
  'high-contrast dark': { ...light, ...block(":root[data-theme='dark']"), ...block(":root[data-contrast='high']"), ...block(":root[data-theme='dark'][data-contrast='high']") },
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background, kind]. kind: 'text' (4.5, or 7 in high contrast), 'aa' (4.5 always), 'ui' (3). */
const PAIRS: Array<[string, string, 'text' | 'aa' | 'ui']> = [
  // body text on every surface
  ['ink', 'paper', 'text'], ['ink', 'surface', 'text'], ['ink', 'raised', 'text'], ['ink', 'sunken', 'text'],
  ['ink-muted', 'paper', 'text'], ['ink-muted', 'surface', 'text'], ['ink-muted', 'raised', 'text'], ['ink-muted', 'sunken', 'text'],
  ['ink-subtle', 'paper', 'aa'], ['ink-subtle', 'surface', 'aa'], ['ink-subtle', 'raised', 'aa'], ['ink-subtle', 'sunken', 'aa'],
  ['ink-inverse', 'ink', 'text'],
  // primary
  ['on-primary', 'primary', 'text'], ['on-primary', 'primary-hover', 'text'],
  ['primary-ink', 'paper', 'text'], ['primary-ink', 'surface', 'text'], ['primary-ink', 'raised', 'text'], ['primary-ink', 'primary-soft', 'text'], ['primary-ink', 'sunken', 'aa'],
  ['ink', 'primary-soft', 'text'], ['ink-muted', 'primary-soft', 'aa'],
  // saffron
  ['on-saffron', 'saffron', 'text'], ['saffron-ink', 'paper', 'text'], ['saffron-ink', 'surface', 'text'], ['saffron-ink', 'raised', 'text'], ['saffron-ink', 'saffron-soft', 'text'], ['ink', 'saffron-soft', 'text'],
  // moss
  ['on-moss', 'moss', 'aa'], ['moss-ink', 'paper', 'text'], ['moss-ink', 'surface', 'text'], ['moss-ink', 'raised', 'text'], ['moss-ink', 'moss-soft', 'text'], ['ink', 'moss-soft', 'text'],
  // terracotta
  ['on-terra', 'terra', 'aa'], ['terra-ink', 'paper', 'text'], ['terra-ink', 'surface', 'text'], ['terra-ink', 'raised', 'text'], ['terra-ink', 'terra-soft', 'text'], ['ink', 'terra-soft', 'text'], ['ink-muted', 'terra-soft', 'aa'],
  // viewfinder
  ['on-viewfinder', 'viewfinder', 'text'], ['on-viewfinder-muted', 'viewfinder', 'text'],
  // graphics and control outlines
  ['line-strong', 'paper', 'ui'], ['line-strong', 'surface', 'ui'], ['line-strong', 'raised', 'ui'], ['line-strong', 'sunken', 'ui'],
  ['primary', 'paper', 'ui'], ['primary', 'surface', 'ui'], ['focus', 'paper', 'ui'], ['focus', 'surface', 'ui'], ['focus', 'raised', 'ui'],
  ['saffron-mark', 'paper', 'ui'], ['saffron-mark', 'surface', 'ui'], ['saffron-mark', 'raised', 'ui'],
  ['moss', 'paper', 'ui'], ['moss', 'surface', 'ui'], ['terra', 'paper', 'ui'], ['terra', 'surface', 'ui'],
  ['chart-thread', 'surface', 'ui'], ['chart-thread', 'paper', 'ui'], ['chart-peak', 'surface', 'ui'], ['chart-peak', 'paper', 'ui'],
];

describe('colour tokens meet WCAG 2.2 contrast', () => {
  for (const [name, tokens] of Object.entries(SETS)) {
    const high = name.startsWith('high-contrast');
    it(`${name}: every text and graphic pair passes`, () => {
      const failures: string[] = [];
      for (const [fg, bg, kind] of PAIRS) {
        const a = tokens[fg];
        const b = tokens[bg];
        if (!a || !b) {
          failures.push(`missing token ${!a ? fg : bg}`);
          continue;
        }
        const min = kind === 'ui' ? 3 : kind === 'text' && high ? 7 : 4.5;
        const ratio = contrast(a, b);
        if (ratio < min) failures.push(`${fg} on ${bg}: ${ratio.toFixed(2)} < ${min}`);
      }
      expect(failures).toEqual([]);
    });
  }

  it('reports the ratios (run with --reporter verbose to copy them into the README)', () => {
    const rows = Object.entries(SETS).map(([name, t]) => ({
      set: name,
      'ink/paper': contrast(t.ink!, t.paper!).toFixed(1),
      'muted/paper': contrast(t['ink-muted']!, t.paper!).toFixed(1),
      'subtle/sunken': contrast(t['ink-subtle']!, t.sunken!).toFixed(1),
      'on-primary/primary': contrast(t['on-primary']!, t.primary!).toFixed(1),
    }));
    expect(rows).toHaveLength(4);
  });
});
