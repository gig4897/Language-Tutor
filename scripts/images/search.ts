/**
 * Find candidate photographs on Wikimedia Commons.
 *
 *   pnpm exec tsx scripts/images/search.ts --lang fr --country CA --category "Marché Jean-Talon"
 *   pnpm exec tsx scripts/images/search.ts --lang fr --country SN --query "thiéboudienne Dakar"
 *   pnpm exec tsx scripts/images/search.ts --lang fr --entry cult:fr:poutine
 *   pnpm exec tsx scripts/images/search.ts --article "pt:Mercado do Peixe (Maputo)" --country MZ
 *   pnpm exec tsx scripts/images/search.ts --cats "Markets in Da"          (find category names)
 *   … --sheet poutine --pick 2,5,7      (contact sheet of chosen candidates, to look at)
 *
 * See README.md for every option. All answers are cached, so repeating a search is free.
 */
import { parseArgs } from 'node:util';
import {
  articleImages,
  cachedFiles,
  categoriesByPrefix,
  categoryFiles,
  fetchFiles,
  imagesOfArticles,
  leadImages,
  listCategory,
  searchFiles,
  walkCategory,
  wikipediaArticles,
  type CommonsFile,
} from './lib/commons';
import { readEntries } from './lib/content-edit';
import { locationEvidence, usability } from './lib/evidence';
import { loadCountries } from './lib/geo';
import { log, summary } from './lib/http';
import { isLang, readPlan } from './lib/manifest';
import { contactSheet } from './lib/media';
import { ensureProxyEnv } from './lib/proxy';
import { fold, normaliseTitle, truncate } from './lib/text';

ensureProxyEnv();

const { values: opt } = parseArgs({
  options: {
    lang: { type: 'string' },
    country: { type: 'string' },
    query: { type: 'string', multiple: true },
    category: { type: 'string', multiple: true },
    depth: { type: 'string', default: '0' },
    list: { type: 'boolean', default: false },
    'max-cats': { type: 'string', default: '8' },
    article: { type: 'string', multiple: true },
    entry: { type: 'string' },
    leads: { type: 'string' },
    articles: { type: 'string' },
    located: { type: 'boolean', default: false },
    terms: { type: 'string' },
    'todo-leads': { type: 'boolean', default: false },
    titles: { type: 'string' },
    cats: { type: 'string' },
    cached: { type: 'string' },
    grep: { type: 'string' },
    limit: { type: 'string', default: '24' },
    offset: { type: 'string', default: '0' },
    all: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    brief: { type: 'boolean', default: false },
    refresh: { type: 'boolean', default: false },
    sheet: { type: 'string' },
    pick: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
  allowPositionals: false,
});

if (opt.help || !(opt.query || opt.category || opt.article || opt.entry || opt.titles || opt.cats || opt.cached || opt.leads || opt.articles || opt['todo-leads'])) {
  console.log(`Find candidate photographs on Wikimedia Commons.

Where to look (combine freely):
  --query "words"          full-text search of Commons files
  --category "Name"        the first --limit files of a Commons category, in one request.
                           With --list (or --grep, --offset, --depth N) the whole category is
                           listed first: shows its sub-categories, lets --grep pick by file
                           name, and --depth N walks N levels of sub-categories (at most
                           --max-cats categories, default 8). One more request per category.
  --article "fr:Title"     photographs a Wikipedia article uses, plus its subject's Commons category
  --entry cult:fr:poutine  the Wikipedia articles a culture note cites as sources
  --leads "fr:A|CA=fr:B"   the lead image of many Wikipedia articles in one or two requests
                           (the cheapest way to get a first candidate for many places at once;
                           "CA=" in front of an article checks that row against Canada)
  --articles "CA=en:A|…"   EVERY photograph used in each of many Wikipedia articles, in a few
                           requests. Best for food and customs: add --located to keep only the
                           pictures that were taken in the right country.
  --todo-leads             like --leads, for every culture note of --lang that has no image yet,
                           using the Wikipedia articles each note cites
  --titles "File:A|File:B" exactly these files
  --cats "Prefix"          list category names that start with a prefix (case-sensitive)
  --cached "regex"         files already in the local cache whose title, description or
                           categories match (no requests at all: try this first)

Narrowing and output:
  --lang fr                marks files already in the plan or rejected for that language
  --country CA             check coordinates, categories and description against this country
  --terms "Dakar,Gorée"    extra place names that count as location evidence in this listing
  --located                show only files with location evidence for their country
  --grep "regex"           keep only files whose title matches (applied before details are fetched)
  --limit 24 --offset 0    how many files to fetch details for
  --all                    also show files that cannot be used (licence, size, type)
  --brief                  one line per file (for long batches)
  --json                   machine-readable output
  --sheet name [--pick 1,4,5]   build a numbered contact sheet in .cache/images/sheets
  --refresh                ignore cached answers`);
  process.exit(opt.help ? 0 : 1);
}

const refresh = { refresh: opt.refresh };
const limit = Number(opt.limit);
const offset = Number(opt.offset);

async function main() {
  if (opt.cats) {
    const cats = await categoriesByPrefix(opt.cats, 60, refresh);
    for (const c of cats) console.log(`${String(c.files).padStart(5)} files ${String(c.subcats).padStart(3)} subcats  ${c.name}`);
    if (!cats.length) console.log('(no category starts with that)');
    if (!(opt.query || opt.category || opt.article || opt.entry || opt.titles || opt.cached || opt.leads || opt.articles || opt['todo-leads'])) return;
  }

  const lang = isLang(opt.lang) ? opt.lang : isLang(opt.entry?.split(':')[1]) ? (opt.entry!.split(':')[1] as typeof opt.lang) : undefined;
  let country = opt.country?.toUpperCase();
  const notes: string[] = [];
  /** title → where it was found */
  const found = new Map<string, string>();
  const add = (title: string, via: string) => {
    const t = normaliseTitle(title);
    if (!found.has(t)) found.set(t, via);
  };

  for (const t of (opt.titles ?? '').split('|').filter(Boolean)) add(t, 'given');
  /** Files whose metadata already came with the search itself. */
  const ready = new Map<string, CommonsFile>();
  if (opt.cached) {
    const hits = cachedFiles(new RegExp(opt.cached, 'i'));
    notes.push(`cache: ${hits.length} file(s) match /${opt.cached}/i`);
    for (const f of hits) {
      ready.set(f.title, f);
      add(f.title, 'cache');
    }
  }

  // Lead images of many articles at once. Each row may carry its own country to check against.
  const rowCountry = new Map<string, string>();
  const wantedLeads: { country?: string; wiki: string; article: string; label: string }[] = [];
  for (const item of (opt.leads ?? '').split('|').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:([A-Za-z]{2})=)?(?:([a-z]{2,3}):)?(.+)$/.exec(item)!;
    wantedLeads.push({ country: m[1]?.toUpperCase(), wiki: m[2] ?? 'en', article: m[3]!, label: `${m[2] ?? 'en'}:${m[3]}` });
  }
  if (opt['todo-leads']) {
    if (!isLang(lang)) throw new Error('--todo-leads needs --lang');
    for (const e of readEntries(lang).filter((x) => x.kind === 'culture' && !x.imageId)) {
      for (const [wiki, article] of wikipediaArticles(e.sources)) wantedLeads.push({ country: e.country, wiki, article, label: `${e.id.split(':')[2]} ← ${wiki}:${article}` });
    }
  }
  const wantedArticles: typeof wantedLeads = [];
  for (const item of (opt.articles ?? '').split('|').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:([A-Za-z]{2})=)?(?:([a-z]{2,3}):)?(.+)$/.exec(item)!;
    wantedArticles.push({ country: m[1]?.toUpperCase(), wiki: m[2] ?? 'en', article: m[3]!, label: `${m[2] ?? 'en'}:${m[3]}` });
  }
  if (wantedArticles.length) {
    const used = await imagesOfArticles(wantedArticles.map((w) => [w.wiki, w.article]), refresh);
    for (const w of wantedArticles) {
      const files = used.get(`${w.wiki}:${w.article.replace(/_/g, ' ').trim()}`) ?? [];
      notes.push(`article ${w.label}: ${files.length} photo(s)`);
      for (const f of files) {
        add(f, w.label);
        if (w.country && !rowCountry.has(normaliseTitle(f))) rowCountry.set(normaliseTitle(f), w.country);
      }
    }
  }
  if (wantedLeads.length) {
    const leads = await leadImages(wantedLeads.map((w) => [w.wiki, w.article]), refresh);
    const none: string[] = [];
    for (const w of wantedLeads) {
      const hit = leads.find((l) => l.wiki === w.wiki && l.article === w.article.replace(/_/g, ' ').trim());
      if (!hit?.lead) {
        none.push(`${w.label}${hit?.missing ? ' (no such article)' : ''}`);
        continue;
      }
      add(hit.lead, w.label);
      if (w.country) rowCountry.set(normaliseTitle(hit.lead), w.country);
    }
    notes.push(`lead images: ${wantedLeads.length - none.length} of ${wantedLeads.length} article(s) have one`);
    if (none.length) notes.push(`no free lead image: ${none.join('; ')}`);
  }

  const articles: [string, string][] = (opt.article ?? []).map((a) => {
    const i = a.indexOf(':');
    return i > 0 && i <= 3 ? [a.slice(0, i), a.slice(i + 1)] : ['en', a];
  });
  if (opt.entry && isLang(lang)) {
    const entry = readEntries(lang).find((e) => e.id === opt.entry);
    if (!entry) throw new Error(`no entry ${opt.entry} in content/${lang}`);
    country ??= entry.country;
    notes.push(`${entry.id} · ${entry.country} ${entry.place} · ${entry.title}`);
    const cited = wikipediaArticles(entry.sources);
    if (!cited.length) notes.push('(this entry cites no Wikipedia article; use --query or --category)');
    articles.push(...cited);
  }
  for (const [wiki, title] of articles) {
    const a = await articleImages(wiki, title, refresh);
    notes.push(`article ${wiki}:${a.article} → ${a.files.length} photo(s)${a.commonsCategory ? `, Commons category "${a.commonsCategory}"` : ''}`);
    for (const f of a.files) add(f, `${wiki}:${a.article}`);
    if (a.commonsCategory) {
      const listing = await listCategory(a.commonsCategory, refresh);
      notes.push(`category "${listing.category}": ${listing.files.length}${listing.truncated ? '+' : ''} file(s), sub-categories: ${listing.subcats.slice(0, 12).join('; ') || 'none'}`);
      for (const f of listing.files) add(f, `cat:${listing.category}`);
    }
  }

  const listing = opt.list || Boolean(opt.grep) || offset > 0 || Number(opt.depth) > 0;
  for (const cat of listing ? [] : (opt.category ?? [])) {
    const { files: got, more } = await categoryFiles(cat, limit, refresh);
    notes.push(`category "${cat}": ${got.length}${more ? '+ (more with --list or --offset)' : ''} file(s)`);
    for (const f of got) {
      ready.set(f.title, f);
      add(f.title, `cat:${cat}`);
    }
  }
  for (const cat of listing ? (opt.category ?? []) : []) {
    const walk = await walkCategory(cat, Number(opt.depth), Number(opt['max-cats']), refresh);
    for (const v of walk.visited) {
      notes.push(`category "${v.category}": ${v.files.length}${v.truncated ? '+' : ''} file(s), sub-categories: ${v.subcats.slice(0, 14).join('; ') || 'none'}${v.subcats.length > 14 ? '; …' : ''}`);
    }
    for (const f of walk.files) add(f.title, `cat:${f.via}`);
  }

  for (const q of opt.query ?? []) {
    const got = await searchFiles(q, limit, refresh);
    notes.push(`search "${q}": ${got.length} hit(s)`);
    for (const f of got) {
      ready.set(f.title, f);
      add(f.title, `search:${q}`);
    }
  }

  // Cheap filters before any metadata is fetched: photographs only, optional title grep.
  const grep = opt.grep ? new RegExp(opt.grep, 'i') : undefined;
  let titles = [...found.keys()].filter((t) => /\.(jpe?g|png|tiff?|webp)$/i.test(t) && (!grep || grep.test(t)));
  const total = titles.length;
  titles = titles.slice(offset, offset + Math.max(limit, wantedLeads.length || wantedArticles.length ? 2000 : 0));
  const files = await fetchFiles(titles.filter((t) => !ready.has(t)), refresh);
  for (const [t, f] of ready) files.set(t, f);

  const plan = isLang(lang) ? readPlan(lang) : undefined;
  const planned = new Map(plan?.images.map((i) => [normaliseTitle(i.title), i.id]) ?? []);
  const rejected = new Map(plan?.rejected.map((r) => [normaliseTitle(r.title), r.reason]) ?? []);
  const shapes = country || rowCountry.size ? await loadCountries() : [];

  const extraTerms = opt.terms ? opt.terms.split(',').map((t) => t.trim()).filter((t) => t.length >= 3) : undefined;
  interface Row {
    n: number;
    file: CommonsFile;
    via: string;
    usable: boolean;
    problems: string[];
    license?: string;
    evidence: string[];
    contradiction?: string;
    coords?: string;
    state?: string;
    /** The country this row was checked against, when rows differ. */
    against?: string;
  }
  const rows: Row[] = [];
  let n = offset;
  for (const t of titles) {
    n++;
    const file = files.get(t);
    if (!file) continue;
    const u = usability(file);
    const row: Row = { n, file, via: found.get(t) ?? '', usable: u.ok, problems: u.problems, license: u.license.license, evidence: [], against: rowCountry.get(t) };
    const against = rowCountry.get(t) ?? country;
    if (against) {
      const loc = await locationEvidence(file, { country: against, place: '', evidence: extraTerms }, shapes, { offline: true });
      row.evidence = loc.evidence.map((e) => e.kind);
      row.contradiction = loc.contradiction;
      row.coords = loc.coordinates ? `${loc.coordinates.verdict}${loc.coordinates.country ? ` ${loc.coordinates.country}` : ''}` : undefined;
    }
    if (planned.has(file.title)) row.state = `in plan as ${planned.get(file.title)}`;
    if (rejected.has(file.title)) row.state = `rejected before: ${rejected.get(file.title)}`;
    rows.push(row);
  }

  if (opt.json) {
    console.log(JSON.stringify(rows, null, 1));
  } else {
    for (const line of notes) console.log(`# ${line}`);
    console.log(`# ${total} candidate file(s); showing ${offset + 1}–${offset + titles.length}${grep ? ` matching /${opt.grep}/` : ''}${country ? `; checking against ${country}` : ''}`);
    let hidden = 0;
    let unlocated = 0;
    for (const r of rows) {
      if (!r.usable && !opt.all) {
        hidden++;
        continue;
      }
      if (opt.located && (!r.evidence.length || r.contradiction)) {
        unlocated++;
        continue;
      }
      const f = r.file;
      const mark = r.contradiction ? '✗' : r.usable ? '✓' : '✗';
      const bits = [
        `${f.width}×${f.height}`,
        r.license ?? f.licenseShort ?? '?',
        truncate(f.author, 40),
        f.date.slice(0, 10),
        f.assessments ? `★${f.assessments}` : '',
        f.lat !== undefined ? `@${f.lat},${f.lon}${r.coords ? ` (${r.coords})` : ''}` : 'no coords',
        country ? `evidence: ${r.evidence.join('+') || 'none yet'}` : '',
      ].filter(Boolean);
      if (opt.brief) {
        const short = [
          `${f.width}×${f.height}`,
          r.license ?? f.licenseShort ?? '?',
          f.date.slice(0, 4),
          f.assessments ? `★${f.assessments}` : '',
          r.coords ? `@${r.coords}` : '',
          r.evidence.length ? `ev:${r.evidence.map((e) => e.slice(0, 4)).join('+')}` : '',
          r.state ? `**${r.state}` : '',
          r.contradiction ? '!!contradicted' : '',
          r.usable ? '' : `!!${r.problems.join('; ')}`,
        ].filter(Boolean);
        const name = f.title.replace(/^File:/, '');
        const desc = fold(f.description).startsWith(fold(name.replace(/\.[a-z]+$/i, '')).slice(0, 24)) ? '' : ` | ${truncate(f.description, 70)}`;
        const from = wantedLeads.length || wantedArticles.length ? ` ⇐ ${r.against ? `${r.against} ` : ''}${r.via}` : '';
        console.log(`${String(r.n).padStart(3)} ${mark} ${truncate(name, 78)} | ${short.join(' ')}${desc}${from}`);
        continue;
      }
      console.log(`${String(r.n).padStart(3)} ${mark} ${f.title}`);
      console.log(`      ${bits.join(' · ')}`);
      if (r.state) console.log(`      ** ${r.state}`);
      if (r.contradiction) console.log(`      !! ${r.contradiction}`);
      if (!r.usable) console.log(`      !! ${r.problems.join('; ')}`);
      if (f.description) console.log(`      “${truncate(f.description, 170)}”`);
      console.log(`      cats: ${truncate(f.categories.slice(0, 8).join('; '), 200) || '(none)'}`);
    }
    if (unlocated) console.log(`# ${unlocated} file(s) without location evidence for their country hidden (--located)`);
    if (hidden) console.log(`# ${hidden} unusable file(s) hidden (licence, size or type); --all shows them`);
  }

  if (opt.sheet) {
    const picks = opt.pick ? new Set(opt.pick.split(',').map(Number)) : undefined;
    const chosen = rows.filter((r) => (picks ? picks.has(r.n) : r.usable && !r.contradiction)).slice(0, 12);
    if (!chosen.length) log('nothing to put on a sheet');
    else {
      const out = await contactSheet(chosen.map((r) => ({ label: `${r.n}  ${r.file.width}×${r.file.height}`, file: r.file })), opt.sheet);
      console.log(`# contact sheet (${chosen.length} picture(s)): ${out}`);
    }
  }
  log(`[${summary()}]`);
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
