import { describe, expect, it } from 'vitest';
import { allowedBlock, vocabularyRules } from './shared';
import type { Pitch } from './shared';

const pitch = (over: Partial<Pitch> = {}): Pitch => ({ cefr: 'A1', level: 1, topRank: 200, extra: [], avoid: [], grammar: [], allowed: Array.from({ length: 60 }, (_, i) => `w${i}`), ...over });
const live = (lang: Parameters<typeof vocabularyRules>[1]['lang'], variety?: string) => vocabularyRules(pitch(), { live: true, lang, ...(variety ? { variety } : {}) }).join('\n');

describe('vocabulary rules', () => {
  it('holds a reading text to the list', () => {
    expect(vocabularyRules(pitch(), { strict: true, lang: 'es' }).join('\n')).toContain('Use ONLY words from the ALLOWED WORDS list');
    expect(allowedBlock(pitch())).toContain('ALLOWED WORDS: w0');
  });

  it('puts being right before the list in conversation', () => {
    expect(live('hi')).not.toContain('ONLY');
    expect(live('hi')).toContain('Never use a listed word for something it does not mean');
    expect(allowedBlock(pitch(), { live: true })).toContain('WORDS THEY KNOW: w0');
  });

  it('says that the Arabic list is Standard when the character speaks Egyptian, and only then', () => {
    expect(live('ar', 'egy')).toContain('عايز, not يريد');
    expect(live('ar', 'msa')).not.toContain('Egyptian');
    expect(live('es')).not.toContain('Egyptian');
  });
});
