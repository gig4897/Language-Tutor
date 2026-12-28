import { describe, expect, it } from 'vitest';
import type { CommonsFile } from './commons';
import { evidenceTerms, locationEvidence, usability } from './evidence';
import { compactNaturalEarth } from './geo';

const square = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const world = compactNaturalEarth({
  features: [
    { properties: { ISO_A2: 'SN', NAME: 'Senegal', NAME_FR: 'Sénégal' }, geometry: { type: 'Polygon', coordinates: square(0, 0, 1, 1) } },
    { properties: { ISO_A2: 'FR', NAME: 'France' }, geometry: { type: 'Polygon', coordinates: square(10, 10, 11, 11) } },
  ],
});

const file = (over: Partial<CommonsFile> = {}): CommonsFile => ({
  title: 'File:Plat de riz.jpg',
  pageUrl: 'https://commons.wikimedia.org/wiki/File:Plat_de_riz.jpg',
  mime: 'image/jpeg',
  width: 3000,
  height: 2000,
  bytes: 1,
  originalUrl: 'https://upload.wikimedia.org/x.jpg',
  thumbUrl: 'https://upload.wikimedia.org/x.jpg',
  thumbWidth: 1280,
  licenseShort: 'CC BY-SA 4.0',
  licenseCode: 'cc-by-sa-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  author: 'Someone',
  uploader: 'Someone',
  description: '',
  date: '2023',
  categories: [],
  assessments: '',
  restrictions: '',
  fetchedAt: '',
  ...over,
});

const offline = { offline: true } as const;

describe('usability', () => {
  it('passes a large, freely licensed photograph', () => {
    expect(usability(file())).toMatchObject({ ok: true, problems: [] });
  });
  it('lists every reason a file cannot be used', () => {
    const u = usability(file({ mime: 'image/svg+xml', width: 800, licenseShort: 'GFDL', licenseCode: 'gfdl', author: '' }));
    expect(u.ok).toBe(false);
    expect(u.problems).toHaveLength(4);
  });
});

describe('evidenceTerms', () => {
  it('uses the parts of the place plus the country’s names', () => {
    expect(evidenceTerms({ country: 'SN', place: 'Marché Kermel, Dakar' }, world).terms).toEqual(['Marché Kermel', 'Dakar', 'Senegal', 'Sénégal']);
  });
  it('prefers the curator’s own terms over the place', () => {
    expect(evidenceTerms({ country: 'SN', place: 'A street, Dakar', evidence: ['Plateau (Dakar)'] }, world).terms).toEqual(['Plateau (Dakar)', 'Senegal', 'Sénégal']);
  });
});

describe('locationEvidence', () => {
  const claim = { country: 'SN', place: 'Dakar' };

  it('finds nothing when nothing names the place', async () => {
    const r = await locationEvidence(file({ categories: ['Rice dishes'], description: 'A plate of rice and fish' }), claim, world, offline);
    expect(r.evidence).toEqual([]);
    expect(r.contradiction).toBeUndefined();
  });

  it('counts coordinates inside the country', async () => {
    const r = await locationEvidence(file({ lat: 0.5, lon: 0.5 }), claim, world, offline);
    expect(r.evidence.map((e) => e.kind)).toEqual(['coordinates']);
  });

  it('reports a contradiction when the coordinates are in another country', async () => {
    const r = await locationEvidence(file({ lat: 10.5, lon: 10.5, categories: ['Restaurants in Dakar'] }), claim, world, offline);
    expect(r.contradiction).toMatch(/inside FR/);
  });

  it('counts a category that names the place', async () => {
    const r = await locationEvidence(file({ categories: ['Rice dishes', 'Restaurants in Dakar'] }), claim, world, offline);
    expect(r.evidence).toEqual([{ kind: 'category', detail: 'category "Restaurants in Dakar" names "Dakar"' }]);
  });

  it('does not treat "Cuisine of Senegal" as proof of where the photo was taken', async () => {
    const r = await locationEvidence(file({ categories: ['Cuisine of Senegal', 'Senegalese cuisine', 'Thieboudienne'] }), claim, world, offline);
    expect(r.evidence).toEqual([]);
    const located = await locationEvidence(file({ categories: ['Food markets in Senegal'] }), claim, world, offline);
    expect(located.evidence.map((e) => e.kind)).toEqual(['category']);
    // …and that holds for the curator's own place names and for nationality categories too
    const own = await locationEvidence(file({ categories: ['Cuisine of Dakar', 'Men of Senegal in 1960'] }), { ...claim, evidence: ['Dakar'] }, world, offline);
    expect(own.evidence).toEqual([]);
  });

  it('does not take "Tour de France" for a place in France', async () => {
    const claimFr = { country: 'FR', place: 'A mountain road' };
    const abroad = await locationEvidence(file({ categories: ['Tour de France 2022, Stage 1 (Copenhagen)'] }), claimFr, world, offline);
    expect(abroad.evidence).toEqual([]);
    const home = await locationEvidence(file({ categories: ['Cycling in France'] }), claimFr, world, offline);
    expect(home.evidence.map((e) => e.kind)).toEqual(['category']);
  });

  it('counts a description or title that names the place, in any language given', async () => {
    const r = await locationEvidence(file({ description: 'Rice and fish ¦ Thiéboudienne servi à DAKAR' }), claim, world, offline);
    expect(r.evidence.map((e) => e.kind)).toEqual(['description']);
    const t = await locationEvidence(file({ title: 'File:Dakar - plat de riz.jpg' }), claim, world, offline);
    expect(t.evidence.map((e) => e.kind)).toEqual(['description']);
  });
});
