/**
 * Apply the curator's plan (scripts/images/plans/<lang>.json): check each planned Commons file,
 * download and convert it, and — once the curator has looked at it — put it in the manifest
 * (content/<lang>/images.json) and attach it to the tasks and culture notes it illustrates.
 *
 *   pnpm exec tsx scripts/images/add.ts fr                       apply the whole plan
 *   pnpm exec tsx scripts/images/add.ts fr --title "File:X.jpg" --id marche-jean-talon \
 *        --country CA --place "Marché Jean-Talon, Montréal" --caption "…" --alt "…" \
 *        --depicts market,fruit --for task:fr:market-jean-talon   add one image to the plan and apply it
 *   pnpm exec tsx scripts/images/add.ts fr --looked marche-jean-talon,poutine   "I have looked at these"
 *   pnpm exec tsx scripts/images/add.ts fr --reject poutine --reason "plate is in a Paris restaurant"
 *   pnpm exec tsx scripts/images/add.ts fr --prune               drop images that left the plan
 *
 * Safe to run again at any time: finished work is skipped, nothing is downloaded twice.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import type { ImageAsset } from '../../src/contracts/content';
import { LANGUAGES, type LangCode } from '../../src/contracts/languages';
import { MEDIA_DIR, REPO_ROOT, today } from './lib/config';
import { fetchFiles } from './lib/commons';
import { readEntries, writeImageId } from './lib/content-edit';
import { writeCredits } from './lib/credits';
import { locationEvidence, usability } from './lib/evidence';
import { loadCountries } from './lib/geo';
import { log, summary } from './lib/http';
import {
  imageId,
  isLang,
  mediaPath,
  mediaRel,
  readManifest,
  readPlan,
  slugOf,
  writeManifest,
  writePlan,
  zPlanImage,
  type PlanImage,
} from './lib/manifest';
import { convert, dimensions, exists, fetchSource } from './lib/media';
import { ensureProxyEnv } from './lib/proxy';
import { normaliseTitle } from './lib/text';

ensureProxyEnv();

const { values: opt, positionals } = parseArgs({
  options: {
    title: { type: 'string' },
    id: { type: 'string' },
    country: { type: 'string' },
    place: { type: 'string' },
    caption: { type: 'string' },
    alt: { type: 'string' },
    depicts: { type: 'string' },
    evidence: { type: 'string' },
    for: { type: 'string' },
    note: { type: 'string' },
    looked: { type: 'string' },
    reject: { type: 'string' },
    reason: { type: 'string' },
    only: { type: 'string' },
    force: { type: 'boolean', default: false },
    prune: { type: 'boolean', default: false },
    refresh: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
  allowPositionals: true,
});

const lang = positionals[0];
if (opt.help || !isLang(lang)) {
  console.log(`Usage: pnpm exec tsx scripts/images/add.ts <lang> [options]

With no options, applies scripts/images/plans/<lang>.json.

Add one image to the plan and apply it:
  --title "File:Name.jpg"   the Commons file            --id slug          becomes img:<lang>:<slug>
  --country CC              where the photo was taken   --place "…"        e.g. "Marché Jean-Talon, Montréal"
  --caption "…"             names the place             --alt "…"          what is visible
  --depicts a,b,c           tags                        --evidence x,y     place names to find in categories/description
  --for id,id               tasks / culture notes it illustrates           --note "…"

After looking at the converted picture:
  --looked id,id            mark as checked by eye: enters the manifest and is attached to its entries
  --reject id --reason "…"  delete it and remember why

Housekeeping:
  --only id,id              work on these plan entries only
  --force                   download and convert again
  --prune                   remove manifest entries, files and imageIds that are no longer in the plan
  --refresh                 ask Commons again instead of using cached answers
  --verbose                 show the evidence for every image, not only new ones`);
  process.exit(opt.help ? 0 : 1);
}

const list = (s: string | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const rel = (p: string) => relative(REPO_ROOT, p);

async function main(lang: LangCode) {
  const plan = readPlan(lang);
  const errors: string[] = [];
  const fail = (id: string, msg: string) => {
    errors.push(`${id}: ${msg}`);
    console.log(`✗ ${id}: ${msg}`);
  };

  // ── changes to the plan asked for on the command line ───────────────────────────────────────
  // The plan file is rewritten only when this run changed it, so that a long download run
  // cannot overwrite what the curator edited by hand in the meantime.
  let planDirty = false;
  let only = opt.only ? new Set(list(opt.only)) : undefined;
  if (opt.title || opt.id) {
    const spec = zPlanImage.safeParse({
      id: opt.id,
      title: opt.title ? normaliseTitle(opt.title) : undefined,
      country: opt.country?.toUpperCase(),
      place: opt.place,
      caption: opt.caption,
      alt: opt.alt,
      depicts: list(opt.depicts),
      ...(opt.evidence ? { evidence: list(opt.evidence) } : {}),
      for: list(opt.for),
      ...(opt.note ? { note: opt.note } : {}),
    });
    if (!spec.success) {
      throw new Error(`cannot add: ${spec.error.issues.map((i) => `--${i.path.join('.')} ${i.message}`).join('; ')}`);
    }
    const at = plan.images.findIndex((i) => i.id === spec.data.id);
    if (at >= 0) plan.images[at] = spec.data;
    else plan.images.push(spec.data);
    planDirty = true;
    only = new Set([...(only ?? []), spec.data.id]);
  }
  for (const id of list(opt.looked)) {
    const spec = plan.images.find((i) => i.id === id);
    if (!spec) fail(id, 'not in the plan, so it cannot be marked as looked at');
    else if (!exists(mediaPath(lang, id))) fail(id, `nothing to have looked at: ${rel(mediaPath(lang, id))} does not exist yet`);
    else {
      spec.looked = true;
      planDirty = true;
    }
  }
  if (opt.reject) {
    const at = plan.images.findIndex((i) => i.id === opt.reject);
    if (at < 0) fail(opt.reject, 'not in the plan, so it cannot be rejected');
    else if (!opt.reason) fail(opt.reject, 'give --reason "why it was turned down"');
    else {
      const [gone] = plan.images.splice(at, 1);
      plan.rejected.push({ title: gone!.title, reason: opt.reason, ...(gone!.for[0] ? { for: gone!.for.join(', ') } : {}) });
      planDirty = true;
      console.log(`− ${gone!.id} rejected: ${opt.reason}`);
    }
  }

  // ── plan-level checks ───────────────────────────────────────────────────────────────────────
  const scope = new Set(LANGUAGES[lang].cultureCountries);
  const entries = new Map(readEntries(lang).map((e) => [e.id, e]));
  const ids = new Set<string>();
  const usedTitles = new Map<string, string>();
  const valid = new Set<string>();
  for (const spec of plan.images) {
    let ok = true;
    const bad = (msg: string) => {
      ok = false;
      fail(spec.id, msg);
    };
    if (ids.has(spec.id)) bad('this id appears twice in the plan');
    ids.add(spec.id);
    const t = normaliseTitle(spec.title);
    if (usedTitles.has(t)) bad(`the same Commons file is already planned as "${usedTitles.get(t)}"`);
    usedTitles.set(t, spec.id);
    if (!scope.has(spec.country)) bad(`country ${spec.country} is out of scope for ${lang}`);
    for (const target of spec.for) {
      const entry = entries.get(target);
      if (!entry) bad(`"${target}" is not a task or culture note of ${lang}`);
      else if (entry.country !== spec.country) bad(`${target} is set in ${entry.country} but this image is from ${spec.country}`);
    }
    if (ok) valid.add(spec.id);
  }

  // ── check, download, convert ────────────────────────────────────────────────────────────────
  const selected = plan.images.filter((s) => valid.has(s.id) && (!only || only.has(s.id)));
  const shapes = await loadCountries();
  const files = await fetchFiles(selected.map((s) => s.title), { refresh: opt.refresh });
  const manifest = new Map(readManifest(lang).map((i) => [i.id, i]));
  const pending: string[] = [];
  let added = 0;
  let unchanged = 0;

  for (const spec of selected) {
    const id = imageId(lang, spec.id);
    const file = files.get(normaliseTitle(spec.title));
    if (!file) {
      fail(spec.id, `Commons has no file called "${spec.title}"`);
      continue;
    }
    const use = usability(file);
    if (!use.ok) {
      fail(spec.id, use.problems.join('; '));
      continue;
    }
    const loc = await locationEvidence(file, spec, shapes, { refresh: opt.refresh });
    if (loc.contradiction) {
      fail(spec.id, `location contradicted — ${loc.contradiction}`);
      continue;
    }
    if (!loc.evidence.length) {
      fail(
        spec.id,
        `no location evidence for ${spec.country}: no usable coordinates, and neither the categories (${file.categories.slice(0, 6).join('; ') || 'none'}) nor the description name the place. Add the spelling Commons uses to "evidence", or choose another file.`,
      );
      continue;
    }

    const dest = mediaPath(lang, spec.id);
    const prev = manifest.get(id);
    const sourceChanged = prev !== undefined && prev.sourceUrl !== file.pageUrl;
    let fresh = false;
    let size: { width: number; height: number; bytes: number };
    try {
      if (opt.force || sourceChanged || !exists(dest)) {
        const src = await fetchSource(file);
        size = await convert(src, dest);
        fresh = true;
      } else {
        size = await dimensions(dest);
      }
    } catch (e) {
      fail(spec.id, `download or conversion failed: ${(e as Error).message}`);
      continue;
    }
    if (sourceChanged && spec.looked) {
      spec.looked = false;
      planDirty = true;
      console.log(`! ${spec.id}: the Commons file changed, so it needs to be looked at again`);
    }

    const kinds = ['coordinates', 'category', 'description'] as const;
    const verifiedBy: ImageAsset['verifiedBy'] = kinds.filter((k) => loc.evidence.some((e) => e.kind === k));
    const showEvidence = () => {
      for (const e of loc.evidence) console.log(`      ${e.kind}: ${e.detail}`);
      if (loc.coordinates && loc.coordinates.verdict !== 'inside') console.log(`      (coordinates: ${loc.coordinates.detail})`);
      if (use.license.ported) console.log(`      (licence is the "${use.license.ported}" port of ${use.license.license}: ${use.license.licenseUrl})`);
      if (file.restrictions) console.log(`      (Commons notes: ${file.restrictions})`);
    };
    const line = `${spec.id}  ${size.width}×${size.height} ${Math.round(size.bytes / 1024)} KB · ${use.license.license} · ${file.author}`;

    if (!spec.looked) {
      manifest.delete(id);
      pending.push(rel(dest));
      console.log(`? ${line}`);
      showEvidence();
      continue;
    }

    const asset: ImageAsset = {
      id,
      file: mediaRel(lang, spec.id),
      width: size.width,
      height: size.height,
      alt: spec.alt,
      caption: spec.caption,
      country: spec.country,
      place: spec.place,
      ...(file.lat !== undefined && file.lon !== undefined && loc.coordinates?.verdict !== 'unknown' ? { lat: file.lat, lon: file.lon } : {}),
      sourceUrl: file.pageUrl,
      author: file.author,
      license: use.license.license!,
      ...(use.license.licenseUrl ? { licenseUrl: use.license.licenseUrl } : {}),
      verifiedAt: today(),
      verifiedBy: [...verifiedBy, 'visual'],
      depicts: spec.depicts,
    };
    if (prev && isDeepStrictEqual({ ...prev, verifiedAt: '' }, { ...asset, verifiedAt: '' })) asset.verifiedAt = prev.verifiedAt;
    const isNew = !prev || !isDeepStrictEqual(prev, asset);
    manifest.set(id, asset);
    if (isNew || fresh) added++;
    else unchanged++;
    if (isNew || fresh || opt.verbose) {
      console.log(`✓ ${line}`);
      showEvidence();
    }
  }

  // ── prune what left the plan ────────────────────────────────────────────────────────────────
  const planned = new Set(plan.images.map((s) => imageId(lang, s.id)));
  const dir = join(MEDIA_DIR, lang);
  const strayFiles = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.webp') && !planned.has(imageId(lang, f.slice(0, -5)))) : [];
  const strayEntries = [...manifest.keys()].filter((id) => !planned.has(id));
  const rejectedSlug = opt.reject && !plan.images.some((i) => i.id === opt.reject) ? opt.reject : undefined;
  for (const id of strayEntries) {
    if (opt.prune || slugOf(id) === rejectedSlug) {
      manifest.delete(id);
      console.log(`− ${id} removed from the manifest`);
    } else console.log(`! ${id} is in the manifest but not in the plan (--prune removes it)`);
  }
  for (const f of strayFiles) {
    if (opt.prune || f === `${rejectedSlug}.webp`) {
      rmSync(join(dir, f));
      console.log(`− ${rel(join(dir, f))} deleted`);
    } else console.log(`! ${rel(join(dir, f))} is not in the plan (--prune deletes it)`);
  }

  // ── write the manifest, then point content at it ────────────────────────────────────────────
  const manifestChanged = writeManifest(lang, [...manifest.values()]);
  const wanted = new Map<string, string>(); // entry id → image id
  for (const spec of plan.images) {
    if (!spec.looked || !manifest.has(imageId(lang, spec.id))) continue;
    for (const target of spec.for) {
      if (wanted.has(target)) fail(spec.id, `${target} already gets ${wanted.get(target)}; an entry can show only one image`);
      else wanted.set(target, imageId(lang, spec.id));
    }
  }
  let attached = 0;
  let detached = 0;
  for (const entry of readEntries(lang)) {
    const want = wanted.get(entry.id);
    try {
      if (want && entry.imageId !== want) {
        if (writeImageId(lang, entry.id, want)) attached++;
      } else if (!want && entry.imageId && (!manifest.has(entry.imageId) || planned.has(entry.imageId))) {
        // The image is gone, or the plan no longer assigns it to this entry.
        if (writeImageId(lang, entry.id, null)) detached++;
      }
    } catch (e) {
      fail(entry.id, `could not update imageId: ${(e as Error).message}`);
    }
  }

  const planChanged = planDirty && writePlan(plan);
  const credits = writeCredits();

  console.log(
    `\n${lang}: ${manifest.size} image(s) in the manifest — ${added} new or updated, ${unchanged} unchanged, ` +
      `${pending.length} waiting to be looked at, ${errors.length} problem(s); ` +
      `imageId set on ${attached} entr${attached === 1 ? 'y' : 'ies'}, cleared on ${detached}.` +
      `${manifestChanged ? ' Manifest written.' : ''}${planChanged ? ' Plan rewritten.' : ''}${credits.changed ? ' CREDITS.md updated.' : ''}`,
  );
  if (pending.length) {
    console.log(`\nLook at each of these (does it show what the caption says, in the right place?), then run\n  add.ts ${lang} --looked <ids>   or   add.ts ${lang} --reject <id> --reason "…"`);
    for (const p of pending) console.log(`  ${p}`);
  }
  log(`[${summary()}]`);
  process.exit(errors.length ? 1 : 0);
}

main(lang).catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
