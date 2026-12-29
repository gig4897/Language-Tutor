import { describe, expect, it } from 'vitest';
import { LANG_CODES } from '@/contracts/languages';
import { voice } from './testing/fakes';
import { classifyVoice, localeRank, rankVoices, splitByQuality, onlyNetworkVoices } from './voices';

describe('localeRank', () => {
  it('follows the speechLocales order', () => {
    expect(localeRank('es-MX', 'es')).toBe(0);
    expect(localeRank('es-US', 'es')).toBe(1);
    expect(localeRank('es-419', 'es')).toBe(2);
    expect(localeRank('es-ES', 'es')).toBe(3);
    expect(localeRank('es-AR', 'es')).toBe(4); // any other region matches the bare "es"
    expect(localeRank('pt-BR', 'pt')).toBeLessThan(localeRank('pt-PT', 'pt'));
  });

  it('accepts the tags Android and other engines really report', () => {
    expect(localeRank('es_MX', 'es')).toBe(0); // underscores
    expect(localeRank('ES-mx', 'es')).toBe(0); // case
    expect(localeRank('spa-MEX', 'es')).toBe(4); // ISO 639-2 with a 3-letter region
    expect(localeRank('cmn-Hans-CN', 'zh')).toBe(0);
    expect(localeRank('zh-Hans-CN', 'zh')).toBe(0);
    expect(localeRank('ar-001', 'ar')).toBe(3);
    expect(localeRank('bn_IN', 'bn')).toBe(1);
    expect(localeRank('hin-IND', 'hi')).toBe(1);
  });

  it('rejects other languages', () => {
    expect(localeRank('en-US', 'es')).toBe(-1);
    expect(localeRank('', 'es')).toBe(-1);
    expect(localeRank('ja-JP', 'zh')).toBe(-1);
  });

  it('never takes Cantonese for Mandarin, but allows Taiwanese Mandarin', () => {
    expect(localeRank('zh-HK', 'zh')).toBe(-1);
    expect(localeRank('yue-HK', 'zh')).toBe(-1);
    expect(localeRank('zh-yue-HK', 'zh')).toBe(-1);
    expect(localeRank('zh-MO', 'zh')).toBe(-1);
    expect(localeRank('zh-TW', 'zh')).toBe(2);
  });

  it('has at least one locale for every launch language', () => {
    for (const lang of LANG_CODES) expect(localeRank(lang, lang)).toBeGreaterThanOrEqual(0);
  });
});

describe('classifyVoice', () => {
  it('reads quality from Apple, Microsoft, Google and Android naming', () => {
    expect(
      classifyVoice(
        voice('Paulina (Premium)', 'es-MX', { voiceURI: 'com.apple.voice.premium.es-MX.Paulina' }),
      ).quality,
    ).toBe('premium');
    expect(
      classifyVoice(
        voice('Paulina (Enhanced)', 'es-MX', {
          voiceURI: 'com.apple.voice.enhanced.es-MX.Paulina',
        }),
      ).quality,
    ).toBe('enhanced');
    expect(
      classifyVoice(
        voice('Paulina', 'es-MX', { voiceURI: 'com.apple.voice.compact.es-MX.Paulina' }),
      ).quality,
    ).toBe('compact');
    expect(classifyVoice(voice('Microsoft Sabina - Spanish (Mexico)', 'es-MX')).quality).toBe(
      'standard',
    );
    expect(
      classifyVoice(
        voice('Microsoft Dalia Online (Natural) - Spanish (Mexico)', 'es-MX', {
          localService: false,
        }),
      ),
    ).toEqual({
      quality: 'network',
      local: false,
    });
    expect(
      classifyVoice(voice('Google español de Estados Unidos', 'es-US', { localService: false }))
        .quality,
    ).toBe('network');
  });

  it('trusts Android voice names over its localService flag', () => {
    expect(classifyVoice(voice('es-us-x-sfb-network', 'es-US', { localService: true })).local).toBe(
      false,
    );
    expect(classifyVoice(voice('es-us-x-sfb-local', 'es-US', { localService: false })).local).toBe(
      true,
    );
  });

  it('marks robotic engines as poor', () => {
    expect(
      classifyVoice(voice('Bengali', 'bn', { voiceURI: 'urn:moz-tts:speechd:Bengali?bn' })).quality,
    ).toBe('poor');
    expect(classifyVoice(voice('eSpeak Hindi', 'hi')).quality).toBe('poor');
    expect(
      classifyVoice(voice('Eddy', 'es-MX', { voiceURI: 'com.apple.eloquence.es-MX.Eddy' })).quality,
    ).toBe('poor');
  });
});

describe('rankVoices', () => {
  const names = (
    lang: Parameters<typeof rankVoices>[1],
    voices: Parameters<typeof rankVoices>[0],
    online = true,
    network = false,
  ) => rankVoices(voices, lang, { online, network }).map((v) => v.voice.name);

  it('puts the taught variety first, then quality', () => {
    const voices = [
      voice('Mónica (Enhanced)', 'es-ES', { voiceURI: 'com.apple.voice.enhanced.es-ES.Monica' }),
      voice('Paulina', 'es-MX', { voiceURI: 'com.apple.voice.compact.es-MX.Paulina' }),
      voice('Paulina (Enhanced)', 'es-MX', { voiceURI: 'com.apple.voice.enhanced.es-MX.Paulina' }),
      voice('Samantha', 'en-US'),
    ];
    expect(names('es', voices)).toEqual(['Paulina (Enhanced)', 'Paulina', 'Mónica (Enhanced)']);
  });

  it('orders quality: premium, enhanced, standard, compact — and leaves network voices out when a local one exists', () => {
    const voices = [
      voice('Compact', 'fr-FR', { voiceURI: 'com.apple.voice.compact.fr-FR.Thomas' }),
      voice('Standard', 'fr-FR'),
      voice('Google français', 'fr-FR', { localService: false }),
      voice('Microsoft Denise Online (Natural)', 'fr-FR', { localService: false }),
      voice('Enhanced', 'fr-FR', { voiceURI: 'com.apple.voice.enhanced.fr-FR.Thomas' }),
      voice('Premium', 'fr-FR', { voiceURI: 'com.apple.voice.premium.fr-FR.Amelie' }),
    ];
    const local = ['Premium', 'Enhanced', 'Standard', 'Compact'];
    expect(names('fr', voices)).toEqual(local);
    // Agreeing to network voices changes nothing while the device has a voice of its own.
    expect(names('fr', voices, true, true)).toEqual(local);
  });

  it('offers network voices only when there is no local voice AND the learner agreed', () => {
    const voices = [
      voice('Google français', 'fr-FR', { localService: false }),
      voice('Microsoft Denise Online (Natural)', 'fr-FR', { localService: false }),
    ];
    expect(names('fr', voices)).toEqual([]);
    expect(names('fr', voices, true, false)).toEqual([]);
    expect(names('fr', voices, true, true)).toEqual([
      'Microsoft Denise Online (Natural)',
      'Google français',
    ]);
    expect(onlyNetworkVoices(voices, 'fr')).toBe(true);
    expect(onlyNetworkVoices([...voices, voice('Thomas', 'fr-FR')], 'fr')).toBe(false);
    expect(onlyNetworkVoices(voices, 'bn')).toBe(false);
  });

  it('counts a voice as local only when the browser says so', () => {
    expect(classifyVoice(voice('Thomas', 'fr-FR', { localService: true })).local).toBe(true);
    expect(classifyVoice(voice('Google français', 'fr-FR', { localService: false })).local).toBe(
      false,
    );
    const silent = { name: 'Mystery', lang: 'fr-FR', voiceURI: 'mystery', default: false } as never;
    expect(classifyVoice(silent).local).toBe(false);
  });

  it('keeps robotic voices last even when their locale is the closest', () => {
    const voices = [voice('espeak pt-BR', 'pt-BR'), voice('Joana', 'pt-PT')];
    const ranked = rankVoices(voices, 'pt');
    expect(ranked.map((v) => v.voice.name)).toEqual(['Joana', 'espeak pt-BR']);
    expect(splitByQuality(ranked).good).toHaveLength(1);
    expect(splitByQuality(ranked).poor).toHaveLength(1);
  });

  it('prefers the default voice, then name, among equals — and is stable', () => {
    const voices = [
      voice('Zoe', 'pt-BR'),
      voice('Ana', 'pt-BR'),
      voice('Bia', 'pt-BR', { default: true }),
    ];
    expect(names('pt', voices)).toEqual(['Bia', 'Ana', 'Zoe']);
  });

  it('drops duplicates and voices of other languages', () => {
    const voices = [
      voice('Lekha', 'hi-IN'),
      voice('Lekha', 'hi-IN'),
      voice('Tingting', 'zh-CN'),
      voice('Sinji', 'zh-HK'),
    ];
    expect(names('hi', voices)).toEqual(['Lekha']);
    expect(names('zh', voices)).toEqual(['Tingting']);
    expect(names('bn', voices)).toEqual([]);
  });

  it('leaves network voices out when offline, agreed or not', () => {
    const voices = [
      voice('Google हिन्दी', 'hi-IN', { localService: false }),
      voice('Lekha', 'hi-IN'),
    ];
    expect(names('hi', voices, true, true)).toEqual(['Lekha']);
    expect(names('hi', voices, false, true)).toEqual(['Lekha']);
    expect(names('hi', [voices[0]!], true, true)).toEqual(['Google हिन्दी']);
    expect(names('hi', [voices[0]!], false, true)).toEqual([]);
  });
});
