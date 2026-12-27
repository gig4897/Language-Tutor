import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { useA11yStore } from '../a11y/store';
import { sampleSentence } from '../sample/data';
import { tokenIndexAtChar, tokenOffsets } from './script';
import { TargetText, tokenState } from './TargetText';

const zh = sampleSentence('zh'); // 我 想 喝 一 杯(glossed) 咖啡(new) 。
const ar = sampleSentence('ar');
const es = sampleSentence('es');

beforeEach(() => {
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
});
afterEach(cleanup);

describe('TargetText — markup', () => {
  it('sets lang, dir and script on the text, and renders every word as a button', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" />);
    const text = container.querySelector('p.tl')!;
    expect(text).toHaveAttribute('lang', 'zh-CN');
    expect(text).toHaveAttribute('dir', 'ltr');
    expect(text).toHaveAttribute('data-script', 'han');
    expect(screen.getAllByRole('button')).toHaveLength(zh.tokens.filter((t) => t.isWord).length);
    expect(text.textContent).toContain('我');
    expect(container.querySelector('.tl-punct')?.textContent).toBe('。');
  });

  it('marks token states: new, glossed, known', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" />);
    const states = Array.from(container.querySelectorAll('.tl-token')).map((el) => el.getAttribute('data-state'));
    expect(states).toEqual(['known', 'known', 'known', 'known', 'glossed', 'new']);
    expect(tokenState(zh.tokens[5]!)).toBe('new');
    expect(screen.getByRole('button', { name: /咖啡.*new word/ })).toBeInTheDocument();
  });

  it('renders plain spans when not interactive', () => {
    render(<TargetText sentence={zh} lang="zh" interactive={false} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('falls back to the raw text when a sentence has no tokens', () => {
    const { container } = render(<TargetText sentence={{ text: 'Hola.', en: 'Hello.', tokens: [] }} lang="es" />);
    expect(container.querySelector('p.tl')?.textContent).toBe('Hola.');
  });
});

describe('TargetText — right-to-left', () => {
  it('renders Arabic with dir="rtl" inside a left-to-right interface', () => {
    const { container } = render(<TargetText sentence={ar} lang="ar" romanization="shown" />);
    const text = container.querySelector('p.tl')!;
    expect(text).toHaveAttribute('dir', 'rtl');
    expect(text).toHaveAttribute('lang', 'ar-EG');
    expect(container.querySelector('.tl-block')).toHaveAttribute('data-dir', 'rtl');
    // Romanisation is Latin script and always left-to-right.
    const rom = container.querySelector('.tl-rom')!;
    expect(rom).toHaveAttribute('dir', 'ltr');
    expect(rom).toHaveAttribute('lang', 'ar-Latn');
  });

  it('moves between words with the arrow keys in visual order (left = next in RTL)', () => {
    render(<TargetText sentence={ar} lang="ar" />);
    const words = screen.getAllByRole('button');
    expect(words[0]).toHaveAttribute('tabindex', '0');
    expect(words[1]).toHaveAttribute('tabindex', '-1');
    words[0]!.focus();
    fireEvent.keyDown(words[0]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(words[1]);
    fireEvent.keyDown(words[1]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(words[0]);
    fireEvent.keyDown(words[0]!, { key: 'End' });
    expect(document.activeElement).toBe(words[words.length - 1]);
  });

  it('uses the opposite arrows for left-to-right text', () => {
    render(<TargetText sentence={es} lang="es" />);
    const words = screen.getAllByRole('button');
    words[0]!.focus();
    fireEvent.keyDown(words[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(words[1]);
  });
});

describe('TargetText — romanisation modes', () => {
  const romCount = (container: HTMLElement) => container.querySelectorAll('.tl-rom').length;

  it('shown: romanisation sits beneath every word', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" romanization="shown" />);
    expect(romCount(container)).toBe(6);
    expect(container.querySelector('.tl-rom')?.textContent).toBe('wǒ');
  });

  it('on-tap: hidden inline, revealed in the gloss', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" romanization="on-tap" />);
    expect(romCount(container)).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /咖啡/ }));
    const gloss = screen.getByRole('dialog', { name: 'Meaning of 咖啡' });
    expect(within(gloss).getByText('kāfēi')).toBeInTheDocument();
  });

  it('off: romanisation appears nowhere', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" romanization="off" />);
    expect(romCount(container)).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /咖啡/ }));
    const gloss = screen.getByRole('dialog');
    expect(within(gloss).queryByText('kāfēi')).not.toBeInTheDocument();
    expect(within(gloss).getByText('coffee')).toBeInTheDocument();
  });

  it('the accessibility setting "always show romanisation" overrides the mode', () => {
    useA11yStore.getState().set('alwaysRomanize', true);
    const { container } = render(<TargetText sentence={zh} lang="zh" romanization="off" />);
    expect(romCount(container)).toBe(6);
  });

  it('per-word override fades romanisation item by item', () => {
    const { container } = render(<TargetText sentence={zh} lang="zh" romanization="off" tokenRomanization={(token) => (token.isNew ? 'shown' : undefined)} />);
    expect(romCount(container)).toBe(1);
    expect(container.querySelector('.tl-rom')?.textContent).toBe('kāfēi');
  });

  it('never romanises a language that has no romanisation', () => {
    const { container } = render(<TargetText sentence={{ ...es, rom: 'x' }} lang="es" romanization="shown" />);
    expect(romCount(container)).toBe(0);
    expect(container.querySelector('.tl-rom-line')).toBeNull();
  });

  it('shows a sentence-level line when the words carry no romanisation of their own', () => {
    const bare = { ...zh, tokens: zh.tokens.map((t) => ({ ...t, rom: undefined })) };
    const { container } = render(<TargetText sentence={bare} lang="zh" romanization="shown" />);
    expect(container.querySelector('.tl-rom-line')?.textContent).toBe(zh.rom);
  });
});

describe('TargetText — tapping a word', () => {
  it('opens a gloss with the meaning, reports the lookup, and closes on Escape with focus restored', () => {
    const onLookup = vi.fn();
    render(<TargetText sentence={zh} lang="zh" onLookup={onLookup} />);
    const word = screen.getByRole('button', { name: /杯/ });
    expect(word).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(word);
    expect(word).toHaveAttribute('aria-expanded', 'true');
    expect(onLookup).toHaveBeenCalledWith(zh.tokens[4], 4);
    const gloss = screen.getByRole('dialog', { name: 'Meaning of 杯' });
    expect(within(gloss).getByText('cup (measure word for drinks)')).toBeInTheDocument();
    expect(document.activeElement).toBe(gloss);
    fireEvent.keyDown(gloss, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(word);
  });

  it('toggles closed when the same word is tapped again and switches when another is tapped', () => {
    render(<TargetText sentence={zh} lang="zh" />);
    const first = screen.getByRole('button', { name: /我/ });
    fireEvent.click(first);
    expect(screen.getByRole('dialog', { name: 'Meaning of 我' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /想/ }));
    expect(screen.getByRole('dialog', { name: 'Meaning of 想' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /想/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"Add to my words" calls back once and then shows the word as saved', () => {
    const onAddWord = vi.fn();
    render(<TargetText sentence={zh} lang="zh" onAddWord={onAddWord} />);
    fireEvent.click(screen.getByRole('button', { name: /咖啡/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to my words' }));
    expect(onAddWord).toHaveBeenCalledTimes(1);
    expect(onAddWord).toHaveBeenCalledWith(zh.tokens[5], 5);
    expect(screen.queryByRole('button', { name: 'Add to my words' })).not.toBeInTheDocument();
    expect(screen.getByText('In my words')).toBeInTheDocument();
  });

  it('shows "In my words" straight away for a word that is already saved, and hides the action when none is given', () => {
    const { unmount } = render(<TargetText sentence={zh} lang="zh" onAddWord={() => {}} isSaved={() => true} />);
    fireEvent.click(screen.getByRole('button', { name: /咖啡/ }));
    expect(screen.getByText('In my words')).toBeInTheDocument();
    unmount();
    render(<TargetText sentence={zh} lang="zh" />);
    fireEvent.click(screen.getByRole('button', { name: /咖啡/ }));
    expect(screen.queryByText('Add to my words')).not.toBeInTheDocument();
  });

  it('closes when the pointer goes down elsewhere', () => {
    render(<TargetText sentence={zh} lang="zh" />);
    fireEvent.click(screen.getByRole('button', { name: /我/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('TargetText — translation and speaking', () => {
  it('keeps the meaning hidden by default and reveals it on request', () => {
    const onReveal = vi.fn();
    const { rerender } = render(<TargetText sentence={es} lang="es" />);
    expect(screen.queryByText(es.en)).not.toBeInTheDocument();
    rerender(<TargetText sentence={es} lang="es" translation="reveal" onRevealTranslation={onReveal} />);
    expect(screen.queryByText(es.en)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show meaning' }));
    expect(screen.getByText(es.en)).toBeInTheDocument();
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('highlights the word being spoken, from an index or a character offset', () => {
    const { container, rerender } = render(<TargetText sentence={zh} lang="zh" speakingIndex={2} />);
    expect(container.querySelector('[data-speaking]')?.textContent).toContain('喝');
    // 咖啡 starts at character 5 of 我想喝一杯咖啡。
    rerender(<TargetText sentence={zh} lang="zh" speakingCharIndex={6} />);
    expect(container.querySelector('[data-speaking]')?.textContent).toContain('咖啡');
    rerender(<TargetText sentence={zh} lang="zh" speakingCharIndex={null} />);
    expect(container.querySelector('[data-speaking]')).toBeNull();
  });
});

describe('token offsets', () => {
  it('maps character positions to word tokens, skipping spaces and punctuation', () => {
    expect(tokenOffsets(es).slice(0, 4)).toEqual([0, 1, 3, 4]); // ¿ · Me · space · das
    expect(es.tokens[tokenIndexAtChar(es, 1)]?.surface).toBe('Me');
    expect(es.tokens[tokenIndexAtChar(es, 3)]?.surface).toBe('Me'); // on the space: still the word before
    expect(es.tokens[tokenIndexAtChar(es, 4)]?.surface).toBe('das');
    expect(tokenIndexAtChar(es, -1)).toBe(-1);
    expect(tokenIndexAtChar(es, 0)).toBe(-1); // the opening ¿ belongs to no word
  });
});
