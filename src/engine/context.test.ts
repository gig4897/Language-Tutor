import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { cefrLabel } from './context';
import { DAY_MS, HOUR_MS, MINUTE_MS } from './params';
import { emptyProfile } from './profile';
import * as record from './record';
import { romanizationFor } from './romanization';
import { Log, T0, make, makePacks } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const packs = makePacks('es', { words: 1200 });
const profile = { ...emptyProfile(), reason: 'Moving to Bogotá', interests: ['music'] };

describe('learnerContext', () => {
  it('describes a beginner by the words they have actually learned', () => {
    const log = new Log();
    const now = T0;
    for (let rank = 1; rank <= 20; rank++) {
      log.append([make.intro('es', `lex:es:w${rank}|noun`)], now - 2 * HOUR_MS);
      if (rank !== 7 && rank !== 13)
        log.append([make.review('es', `lex:es:w${rank}|noun`, 3)], now - HOUR_MS + rank);
    }
    const context = engine.learnerContext(
      engine.reduce('es', log.events, packs.lexicon, now),
      profile,
      packs.lexicon,
    );
    expect(context.lang).toBe('es');
    expect(context.level).toBe(0);
    expect(context.cefrLabel).toBe('pre-A1 (beginner, working towards A1)');
    expect(context.reason).toBe('Moving to Bogotá');
    expect(context.interests).toEqual(['music']);
    expect(context.knownTopRank).toBe(20); // 18 of the top 20 known: at least 90 %
    expect(context.unknownInBand).toEqual(['w7', 'w13']);
    expect(context.knownExtra).toEqual([]);
    expect(context.grammarSeen).toEqual([]);
    expect(context.recentErrors).toEqual([]);
  });

  it('describes a placed learner by ability, plus captured words beyond their band and gaps within it', () => {
    const log = new Log();
    const now = T0;
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'B1' }), now - 10 * DAY_MS);
    // A word well beyond the band, captured and since learned; a common word looked up (so: not known).
    log.append(
      record.lensCapture({
        state: engine.reduce('es', log.events, packs.lexicon, now),
        mode: 'object',
        items: [
          { itemId: 'lex:es:semáforo|noun', snapshot: { text: 'semáforo', en: 'traffic light' } },
        ],
        now: now - 2 * DAY_MS,
      }),
      now,
    );
    log.append([make.review('es', 'lex:es:semáforo|noun', 3)], now - DAY_MS);
    log.append([make.intro('es', 'lex:es:w40|noun', 'lookup')], now - HOUR_MS);
    log.append(
      [make.intro('es', 'gram:es:point-1'), make.intro('es', 'gram:es:point-0')],
      now - 3 * DAY_MS,
    );
    const state = engine.reduce('es', log.events, packs.lexicon, now);
    const context = engine.learnerContext(state, profile, packs.lexicon);

    expect(context.level).toBeGreaterThan(2);
    expect(context.cefrLabel).toBe('A2 (working towards B1)');
    expect(context.knownTopRank).toBeGreaterThan(400);
    expect(context.knownTopRank).toBeLessThan(1000);
    expect(context.unknownInBand).toEqual(['w40']);
    expect(context.knownExtra).toEqual(['semáforo']);
    expect(context.grammarSeen.sort()).toEqual(['gram:es:point-0', 'gram:es:point-1']);
    // Everything up to knownTopRank really is counted as known, bar the listed gaps.
    for (const entry of packs.lexicon) {
      if (entry.rank <= context.knownTopRank && entry.lemma !== 'w40')
        expect(engine.isKnown(state, entry.id, entry.b, now)).toBe(true);
    }
  });

  it('lists the most recent unrepaired errors, newest first', () => {
    const log = new Log();
    for (let i = 0; i < 8; i++) {
      log.append(
        [
          {
            type: 'error.logged',
            lang: 'es',
            said: `mal ${i}`,
            corrected: `bien ${i}`,
            note: 'n',
            category: 'grammar',
            itemId: `chunk:es:err-${i}`,
            skill: 'speaking',
          },
        ],
        T0 + i * MINUTE_MS,
      );
    }
    log.append([make.review('es', 'chunk:es:err-7', 3)], T0 + HOUR_MS); // the newest one has been repaired
    const context = engine.learnerContext(
      engine.reduce('es', log.events, [], T0 + 2 * HOUR_MS),
      profile,
      [],
    );
    expect(context.recentErrors.map((e) => e.said)).toEqual([
      'mal 6',
      'mal 5',
      'mal 4',
      'mal 3',
      'mal 2',
    ]);
    expect(context.knownTopRank).toBe(0);
  });

  it('labels levels for the model', () => {
    expect(cefrLabel(0.4)).toBe('pre-A1 (beginner, working towards A1)');
    expect(cefrLabel(1.2)).toBe('A1 (working towards A2)');
    expect(cefrLabel(3.9)).toBe('B1 (working towards B2)');
    expect(cefrLabel(5.5)).toBe('C1 (working towards C2)');
    expect(cefrLabel(6)).toBe('C2');
  });
});

describe('romanizationFor (rule 10, per item)', () => {
  it('shown at first, on tap after about five exposures, gone at mastery', () => {
    expect(romanizationFor('hi', undefined)).toBe('shown');
    expect(romanizationFor('hi', { encounters: 2, stage: 'introduced' })).toBe('shown');
    expect(romanizationFor('hi', { encounters: 5, stage: 'learning' })).toBe('on-tap');
    expect(romanizationFor('hi', { encounters: 40, stage: 'lapsed' })).toBe('on-tap');
    expect(romanizationFor('hi', { encounters: 12, stage: 'known' })).toBe('off');
  });

  it('stays on for learners who asked for it, and never applies to Latin-script languages', () => {
    expect(
      romanizationFor('zh', { encounters: 12, stage: 'known' }, { alwaysRomanize: true }),
    ).toBe('shown');
    expect(romanizationFor('es', undefined)).toBe('off');
    expect(
      romanizationFor('fr', { encounters: 0, stage: 'introduced' }, { alwaysRomanize: true }),
    ).toBe('off');
  });
});
