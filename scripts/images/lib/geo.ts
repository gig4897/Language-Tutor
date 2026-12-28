/**
 * "Do these coordinates fall inside the country the caption claims?"
 *
 * Uses the Natural Earth 1:50m country outlines (public domain), fetched once into
 * .cache/images/geo and reduced to a compact file. The outlines are generalised, so a point
 * within BORDER_KM of another country is reported as "border": it neither proves nor contradicts
 * the claim, and the curator must rely on other evidence.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE_DIR, NATURAL_EARTH_URL } from './config';
import { log } from './http';

export interface CountryShape {
  /** ISO 3166-1 alpha-2 where there is one, else Natural Earth's three-letter code. */
  code: string;
  /** Names in several languages, for matching against categories and descriptions. */
  names: string[];
  bbox: [minLon: number, minLat: number, maxLon: number, maxLat: number];
  /** polygons → rings → flat [lon, lat, lon, lat, …] in degrees. */
  polygons: number[][][];
}

/** Points closer than this to a second country are too close to call with 1:50m outlines. */
export const BORDER_KM = 5;
/** A point further than this from every outline (open sea) tells us nothing. */
export const OFFSHORE_KM = 30;

const KM_PER_DEG = 111.2;

/** Reduce the Natural Earth GeoJSON to what we need. Exported for tests. */
export function compactNaturalEarth(geojson: any): CountryShape[] {
  const byCode = new Map<string, CountryShape>();
  for (const f of geojson.features ?? []) {
    const p = f.properties ?? {};
    const iso = [p.ISO_A2_EH, p.ISO_A2].find((c: unknown) => typeof c === 'string' && /^[A-Z]{2}$/.test(c));
    const code: string = iso ?? p.ADM0_A3 ?? 'XX';
    const names = [...new Set([p.NAME, p.NAME_LONG, p.ADMIN, p.NAME_EN, p.NAME_FR, p.NAME_ES, p.NAME_PT, p.NAME_DE, p.FORMAL_EN]
      .filter((n: unknown): n is string => typeof n === 'string' && n.length > 2))];
    const polys: number[][][][] = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : (f.geometry?.coordinates ?? []);
    const shape = byCode.get(code) ?? { code, names: [], bbox: [180, 90, -180, -90], polygons: [] };
    shape.names = [...new Set([...shape.names, ...names])];
    for (const poly of polys) {
      const rings: number[][] = [];
      for (const ring of poly) {
        const flat: number[] = [];
        for (const pt of ring) {
          const lon = Math.round(pt[0]! * 1000) / 1000;
          const lat = Math.round(pt[1]! * 1000) / 1000;
          if (flat.length >= 2 && flat[flat.length - 2] === lon && flat[flat.length - 1] === lat) continue;
          flat.push(lon, lat);
          shape.bbox = [Math.min(shape.bbox[0], lon), Math.min(shape.bbox[1], lat), Math.max(shape.bbox[2], lon), Math.max(shape.bbox[3], lat)];
        }
        if (flat.length >= 8) rings.push(flat);
      }
      if (rings.length) shape.polygons.push(rings);
    }
    byCode.set(code, shape);
  }
  return [...byCode.values()];
}

let loaded: CountryShape[] | undefined;

/** Country outlines, downloading and compacting Natural Earth on first use. */
export async function loadCountries(): Promise<CountryShape[]> {
  if (loaded) return loaded;
  const dir = join(CACHE_DIR, 'geo');
  const compact = join(dir, 'countries-50m.json');
  if (!existsSync(compact)) {
    const raw = join(dir, 'ne_50m_admin_0_countries.geojson');
    mkdirSync(dir, { recursive: true });
    if (!existsSync(raw)) {
      log('fetching Natural Earth country outlines (once)…');
      const res = await fetch(NATURAL_EARTH_URL, { redirect: 'follow' });
      if (!res.ok) throw new Error(`could not fetch country outlines: HTTP ${res.status} for ${NATURAL_EARTH_URL}`);
      writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
    }
    writeFileSync(compact, JSON.stringify(compactNaturalEarth(JSON.parse(readFileSync(raw, 'utf8')))));
  }
  loaded = JSON.parse(readFileSync(compact, 'utf8')) as CountryShape[];
  return loaded;
}

function inRing(ring: number[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]!, yi = ring[i + 1]!, xj = ring[j]!, yj = ring[j + 1]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in km from a point to the nearest edge of a ring (flat-earth approximation). */
function ringDistanceKm(ring: number[], lon: number, lat: number): number {
  const kx = KM_PER_DEG * Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = (ring[j]! - lon) * kx, ay = (ring[j + 1]! - lat) * KM_PER_DEG;
    const bx = (ring[i]! - lon) * kx, by = (ring[i + 1]! - lat) * KM_PER_DEG;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx, py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (d < best) best = d;
  }
  return best;
}

export interface Nearby {
  code: string;
  /** 0 when the point is inside the outline. */
  km: number;
  /** Distance to the outline itself, whether the point is inside or outside. */
  edgeKm: number;
  inside: boolean;
}

/** Countries whose outline contains the point or lies within `withinKm` of it, nearest first. */
export function nearbyCountries(shapes: CountryShape[], lat: number, lon: number, withinKm = 60): Nearby[] {
  const padLat = withinKm / KM_PER_DEG;
  const padLon = withinKm / (KM_PER_DEG * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const out: Nearby[] = [];
  for (const s of shapes) {
    if (lon < s.bbox[0] - padLon || lon > s.bbox[2] + padLon || lat < s.bbox[1] - padLat || lat > s.bbox[3] + padLat) continue;
    let inside = false;
    let edge = Infinity;
    for (const poly of s.polygons) {
      let within = false;
      for (const ring of poly) {
        if (inRing(ring, lon, lat)) within = !within; // outer ring toggles in, a hole toggles out
        edge = Math.min(edge, ringDistanceKm(ring, lon, lat));
      }
      if (within) inside = true;
    }
    if (inside || edge <= withinKm) out.push({ code: s.code, km: inside ? 0 : edge, edgeKm: edge, inside });
  }
  return out.sort((a, b) => a.km - b.km || a.edgeKm - b.edgeKm);
}

export type CoordinateVerdict =
  /** Clearly inside the claimed country: counts as location evidence. */
  | 'inside'
  /** Too close to another country to call: no evidence either way. */
  | 'border'
  /** Clearly in a different country: contradicts the claim. */
  | 'outside'
  /** Open sea, or no outline nearby. */
  | 'unknown';

export interface CoordinateCheck {
  verdict: CoordinateVerdict;
  /** The country the point most plausibly belongs to. */
  country?: string;
  detail: string;
}

export function checkCoordinates(shapes: CountryShape[], lat: number, lon: number, claimed: string): CoordinateCheck {
  const near = nearbyCountries(shapes, lat, lon);
  const at = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const top = near[0];
  if (!top || top.km > OFFSHORE_KM) return { verdict: 'unknown', detail: `${at} is not near any country outline` };
  // How much closer the point is to `top` than to the next country. For a point inside `top`
  // that is its distance to the nearest foreign outline.
  const other = near.find((n) => n.code !== top.code);
  const margin = other ? other.km - top.km : Infinity;
  const where = top.inside ? `inside ${top.code}` : `${top.km.toFixed(1)} km off ${top.code}`;
  const next = other ? `; ${other.code} is ${other.km.toFixed(1)} km away` : '';
  if (margin < BORDER_KM) {
    const involved = claimed === top.code || claimed === other?.code;
    return {
      verdict: involved ? 'border' : 'outside',
      country: top.code,
      detail: `${at} is ${where}${next}${involved ? ' (too close to the border to call)' : ''}`,
    };
  }
  return { verdict: top.code === claimed ? 'inside' : 'outside', country: top.code, detail: `${at} is ${where}${next}` };
}

/** Names of a country in several languages ("Ivory Coast", "Côte d'Ivoire"…). */
export function countryNames(shapes: CountryShape[], code: string): string[] {
  return shapes.find((s) => s.code === code)?.names ?? [];
}
