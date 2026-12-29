/**
 * Maps the licence Wikimedia Commons reports for a file onto the app's allow-list
 * (`IMAGE_LICENSES` in src/contracts/content.ts). Anything that is not on the list is refused.
 */
import { IMAGE_LICENSES } from '../../../src/contracts/content';

export type ImageLicense = (typeof IMAGE_LICENSES)[number];

export interface LicenseVerdict {
  ok: boolean;
  license?: ImageLicense;
  licenseUrl?: string;
  /** Set for country-ported Creative Commons licences ("CC BY-SA 3.0 de" → "de"). */
  ported?: string;
  /** Why the file was refused. */
  reason?: string;
}

const ALLOWED = new Set<string>(IMAGE_LICENSES);

const deedUrl = (license: ImageLicense): string | undefined => {
  if (license === 'CC0') return 'https://creativecommons.org/publicdomain/zero/1.0/';
  if (license === 'Public domain') return undefined;
  const m = /^CC (BY(?:-SA)?) (\d\.\d)$/.exec(license);
  return m ? `https://creativecommons.org/licenses/${m[1]!.toLowerCase()}/${m[2]}/` : undefined;
};

const cleanUrl = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  const u = url.trim().replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
  try {
    return new URL(u).protocol === 'https:' ? u : undefined;
  } catch {
    return undefined;
  }
};

/**
 * @param short  extmetadata.LicenseShortName, e.g. "CC BY-SA 4.0", "Public domain", "CC BY 3.0 br"
 * @param code   extmetadata.License, e.g. "cc-by-sa-4.0", "pd", "cc0"
 * @param url    extmetadata.LicenseUrl
 */
export function normaliseLicense(short: string | undefined, code?: string, url?: string): LicenseVerdict {
  const label = (short ?? '').trim();
  const text = `${label} | ${(code ?? '').trim()}`.toLowerCase().replace(/_/g, '-');
  const given = cleanUrl(url);
  if (!label && !code) return { ok: false, reason: 'no licence information on the file page' };

  if (/\b(nc|nd)\b/.test(text)) return { ok: false, reason: `licence "${label}" restricts reuse` };

  if (/\bcc[- ]?0\b|cc[- ]zero|creative commons zero/.test(text)) {
    return { ok: true, license: 'CC0', licenseUrl: deedUrl('CC0') };
  }

  // "CC BY-SA 4.0", "cc-by-sa-3.0-de", "CC BY 2.0", "CC BY-SA 4.0,3.0,2.5,2.0,1.0"
  const cc = /\bcc[- ]by(?:[- ](sa))?[- ](\d\.\d)(?:[- ]([a-z]{2,3})\b)?/.exec(text);
  if (cc) {
    const name = `CC BY${cc[1] ? '-SA' : ''} ${cc[2]}`;
    if (!ALLOWED.has(name)) return { ok: false, reason: `licence "${label}" (${name}) is not on the allow-list` };
    const license = name as ImageLicense;
    const ported = cc[3] && !['or', 'and', 'igo'].includes(cc[3]) ? cc[3] : undefined;
    if (cc[3] === 'igo') return { ok: false, reason: `licence "${label}" (IGO variant) is not on the allow-list` };
    return { ok: true, license, licenseUrl: given ?? deedUrl(license), ...(ported ? { ported } : {}) };
  }

  if (/^(public domain|pd\b|pdm\b|cc pdm|pd-)/.test(label.toLowerCase()) || /^(pd|pd-.*|cc-pd.*|publicdomain)$/.test((code ?? '').toLowerCase())) {
    return { ok: true, license: 'Public domain', ...(given ? { licenseUrl: given } : {}) };
  }

  return { ok: false, reason: `licence "${label || code}" is not on the allow-list` };
}
