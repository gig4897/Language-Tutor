/**
 * Decides whether a Commons file may be used for a planned image: licence on the allow-list,
 * big enough, a real photograph, and at least one piece of location evidence that the picture
 * was taken in the country the caption claims.
 */
import { MIN_SOURCE_WIDTH } from './config';
import { parentCategories, type CommonsFile } from './commons';
import { checkCoordinates, countryNames, type CoordinateCheck, type CountryShape } from './geo';
import type { ApiOptions } from './http';
import { normaliseLicense, type LicenseVerdict } from './license';
import { fold, mentions, truncate } from './text';

export const PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/tiff', 'image/webp']);

/**
 * Categories like "Cuisine of Senegal" or "Men of Brazil in 1890" say what a thing is, not where
 * the photo was taken (the dish may have been photographed in Paris). A place name in such a
 * category proves nothing.
 * The same goes for an event that merely carries the country's name ("Tour de France" stages are
 * also ridden in Belgium, Denmark, Spain…).
 */
const ATTRIBUTIVE = /^(cuisine|culture|music|musicians|people|men|women|writers|artists|singers|art|history|languages?|literature|cinema|religion|sports?|symbols|flags?|maps?|dishes|food|drinks?|beverages|clothing|dances?|traditions|festivals|economy|politics)\s+(of|from)\b|\bcuisine$|\bdishes$|\btour de france\b/i;

export interface Evidence {
  kind: 'coordinates' | 'category' | 'description';
  detail: string;
}

export interface Usability {
  ok: boolean;
  license: LicenseVerdict;
  problems: string[];
}

/** Checks that do not depend on the claimed place: file type, size and licence. */
export function usability(file: CommonsFile): Usability {
  const license = normaliseLicense(file.licenseShort, file.licenseCode, file.licenseUrl);
  const problems: string[] = [];
  if (!PHOTO_MIMES.has(file.mime)) problems.push(`not a photograph format (${file.mime || 'unknown type'})`);
  if (file.width < MIN_SOURCE_WIDTH) problems.push(`only ${file.width} px wide (minimum ${MIN_SOURCE_WIDTH})`);
  if (!license.ok) problems.push(license.reason ?? 'licence not accepted');
  if (!file.author) problems.push('no author to credit');
  return { ok: problems.length === 0, license, problems };
}

export interface Claim {
  country: string;
  place: string;
  /** Curator-supplied place names; when absent they are derived from `place` and the country. */
  evidence?: string[];
}

/** The place names we look for: the curator's list, or the parts of `place` plus country names. */
export function evidenceTerms(claim: Claim, shapes: CountryShape[]): { terms: string[] } {
  const names = countryNames(shapes, claim.country);
  const own = claim.evidence?.length ? claim.evidence : claim.place.split(/[,;()]/).map((s) => s.trim());
  return { terms: [...new Set([...own, ...names].filter((t) => fold(t).length >= 3))] };
}

export interface LocationCheck {
  evidence: Evidence[];
  coordinates?: CoordinateCheck;
  /** Set when something contradicts the claimed country: the file must not be used. */
  contradiction?: string;
}

/**
 * Collect location evidence for `file` being in `claim.country`.
 * When the file's own categories do not name the place, its parent categories are looked up
 * (up to `depth` levels, one cached request per level) to follow the category chain.
 */
export async function locationEvidence(
  file: CommonsFile,
  claim: Claim,
  shapes: CountryShape[],
  opts: ApiOptions & { depth?: number; offline?: boolean } = {},
): Promise<LocationCheck> {
  const out: LocationCheck = { evidence: [] };
  const { terms } = evidenceTerms(claim, shapes);

  if (file.lat !== undefined && file.lon !== undefined) {
    const check = checkCoordinates(shapes, file.lat, file.lon, claim.country);
    out.coordinates = check;
    if (check.verdict === 'inside') out.evidence.push({ kind: 'coordinates', detail: check.detail });
    if (check.verdict === 'outside') out.contradiction = `coordinates ${check.detail}, not in ${claim.country}`;
  }

  // An attributive category ("Cuisine of Bahia") proves nothing, whichever name it carries.
  const matchCategory = (cat: string): string | undefined => (ATTRIBUTIVE.test(cat) ? undefined : terms.find((t) => mentions(cat, t)));

  let chain: { cat: string; path: string }[] = file.categories.map((c) => ({ cat: c, path: c }));
  const seen = new Set(chain.map((c) => c.cat));
  let found: Evidence | undefined;
  const depth = opts.depth ?? 2;
  for (let level = 0; level <= depth && chain.length && !found; level++) {
    for (const { cat, path } of chain) {
      const term = matchCategory(cat);
      if (term) {
        found = { kind: 'category', detail: `category "${path}" names "${term}"` };
        break;
      }
    }
    if (found || level === depth || opts.offline) break;
    const parents = await parentCategories(chain.map((c) => c.cat), opts);
    const next: { cat: string; path: string }[] = [];
    for (const { cat, path } of chain) {
      for (const parent of parents.get(cat) ?? []) {
        if (seen.has(parent)) continue;
        seen.add(parent);
        next.push({ cat: parent, path: `${path} → ${parent}` });
      }
    }
    chain = next.slice(0, 40);
  }
  if (found) out.evidence.push(found);

  const text = `${file.description} ¦ ${file.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '')}`;
  const term = terms.find((t) => mentions(text, t));
  if (term) {
    out.evidence.push({ kind: 'description', detail: `description/title mentions "${term}": “${truncate(text, 110)}”` });
  }
  return out;
}
