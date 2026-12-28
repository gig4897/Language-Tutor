import { describe, expect, it } from 'vitest';
import { IMAGE_LICENSES } from '../../../src/contracts/content';
import { normaliseLicense } from './license';

describe('normaliseLicense', () => {
  it('maps the common Commons licences onto the allow-list', () => {
    expect(normaliseLicense('CC BY-SA 4.0', 'cc-by-sa-4.0', 'https://creativecommons.org/licenses/by-sa/4.0')).toMatchObject({ ok: true, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0' });
    expect(normaliseLicense('CC BY 2.0', 'cc-by-2.0', 'http://creativecommons.org/licenses/by/2.0')).toMatchObject({ ok: true, license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0' });
    expect(normaliseLicense('CC0', 'cc0')).toMatchObject({ ok: true, license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' });
    expect(normaliseLicense('Public domain', 'pd')).toMatchObject({ ok: true, license: 'Public domain' });
    expect(normaliseLicense('PDM', 'cc-pd-mark')).toMatchObject({ ok: true, license: 'Public domain' });
  });

  it('only ever returns licences from the contract', () => {
    for (const [short, code] of [['CC BY-SA 3.0', 'cc-by-sa-3.0'], ['CC BY 2.5', 'cc-by-2.5'], ['CC BY-SA 2.0', ''], ['', 'cc-by-4.0']] as const) {
      const v = normaliseLicense(short, code);
      expect(v.ok).toBe(true);
      expect(IMAGE_LICENSES).toContain(v.license);
    }
  });

  it('takes the first version of a multi-version licence and fills in the deed URL', () => {
    expect(normaliseLicense('CC BY-SA 4.0,3.0,2.5,2.0,1.0', 'cc-by-sa-4.0,3.0,2.5,2.0,1.0')).toMatchObject({ ok: true, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' });
  });

  it('accepts country ports under the base name, keeps the port’s own deed URL and says so', () => {
    expect(normaliseLicense('CC BY 3.0 br', 'cc-by-3.0-br', 'https://creativecommons.org/licenses/by/3.0/br/deed.en')).toEqual({
      ok: true,
      license: 'CC BY 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/3.0/br/deed.en',
      ported: 'br',
    });
    expect(normaliseLicense('CC BY-SA 2.0 fr', 'cc-by-sa-2.0-fr').ported).toBe('fr');
    expect(normaliseLicense('CC BY-SA 3.0', 'cc-by-sa-3.0-migrated').ported).toBeUndefined();
  });

  it('refuses everything else', () => {
    for (const [short, code] of [
      ['GFDL', 'gfdl'],
      ['CC BY-SA 1.0', 'cc-by-sa-1.0'],
      ['CC BY-NC 2.0', 'cc-by-nc-2.0'],
      ['CC BY-NC-SA 4.0', ''],
      ['CC BY-ND 2.0', 'cc-by-nd-2.0'],
      ['CC BY-SA 3.0 IGO', 'cc-by-sa-3.0-igo'],
      ['Attribution', 'attribution'],
      ['Copyrighted free use', ''],
      ['No restrictions', ''],
      ['GODL-India', 'godl-india'],
      ['FAL', 'fal'],
      ['', ''],
      [undefined, undefined],
    ] as const) {
      const v = normaliseLicense(short, code);
      expect(v.ok, `${short} / ${code}`).toBe(false);
      expect(v.reason).toBeTruthy();
    }
  });
});
