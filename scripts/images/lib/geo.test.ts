import { describe, expect, it } from 'vitest';
import { checkCoordinates, compactNaturalEarth, countryNames, nearbyCountries } from './geo';

/** Two square "countries" side by side along the meridian lon = 1, and an island far away. */
const square = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const world = compactNaturalEarth({
  features: [
    { properties: { ISO_A2: 'AA', ISO_A2_EH: 'AA', NAME: 'Aland', NAME_FR: 'Alande' }, geometry: { type: 'Polygon', coordinates: square(0, 0, 1, 1) } },
    { properties: { ISO_A2: '-99', ISO_A2_EH: 'BB', NAME: 'Beland' }, geometry: { type: 'MultiPolygon', coordinates: [square(1, 0, 2, 1), square(5, 5, 5.2, 5.2)] } },
    { properties: { ISO_A2: '-99', ISO_A2_EH: '-99', ADM0_A3: 'CCC', NAME: 'Nowhere' }, geometry: { type: 'Polygon', coordinates: square(40, 40, 41, 41) } },
  ],
});

describe('compactNaturalEarth', () => {
  it('prefers ISO codes, falls back to the three-letter code, and keeps names', () => {
    expect(world.map((c) => c.code)).toEqual(['AA', 'BB', 'CCC']);
    expect(countryNames(world, 'AA')).toEqual(['Aland', 'Alande']);
    expect(world[1]!.polygons.length).toBe(2);
    expect(world[0]!.bbox).toEqual([0, 0, 1, 1]);
  });
});

describe('checkCoordinates', () => {
  it('accepts a point well inside the claimed country', () => {
    const c = checkCoordinates(world, 0.5, 0.5, 'AA');
    expect(c.verdict).toBe('inside');
    expect(c.country).toBe('AA');
  });

  it('contradicts a claim when the point is well inside another country', () => {
    const c = checkCoordinates(world, 0.5, 1.5, 'AA');
    expect(c.verdict).toBe('outside');
    expect(c.country).toBe('BB');
  });

  it('will not call a point that is within a few km of the border', () => {
    expect(checkCoordinates(world, 0.5, 0.99, 'AA').verdict).toBe('border'); // about 1 km from BB
    expect(checkCoordinates(world, 0.5, 1.01, 'AA').verdict).toBe('border'); // just inside BB
    expect(checkCoordinates(world, 0.5, 0.99, 'CCC').verdict).toBe('outside'); // neither neighbour
  });

  it('assigns a point just off the coast to the nearest country', () => {
    const c = checkCoordinates(world, -0.05, 0.3, 'AA'); // about 5.5 km south of AA, 78 km from BB
    expect(c.verdict).toBe('inside');
    expect(c.detail).toMatch(/km off AA/);
  });

  it('knows nothing about the open sea', () => {
    expect(checkCoordinates(world, 20, 20, 'AA').verdict).toBe('unknown');
  });

  it('handles the second polygon of a multi-part country', () => {
    expect(checkCoordinates(world, 5.1, 5.1, 'BB').verdict).toBe('inside');
  });
});

describe('nearbyCountries', () => {
  it('lists the containing country first, then neighbours by distance', () => {
    const near = nearbyCountries(world, 0.5, 0.9);
    expect(near.map((n) => n.code)).toEqual(['AA', 'BB']);
    expect(near[0]!.inside).toBe(true);
    expect(near[1]!.km).toBeGreaterThan(9);
    expect(near[1]!.km).toBeLessThan(12.5);
  });
});
