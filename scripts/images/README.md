# Image curation tools

Every picture in the app comes from Wikimedia Commons, has a checked licence, and may only
illustrate content set in the **same country** (plan rule 14). These scripts find candidates,
check them, convert them and keep the books. Run them with `pnpm exec tsx scripts/images/<file>`.

| File | What it does |
| --- | --- |
| `search.ts` | Finds candidates and shows licence, author, size, date, coordinates and whether each file can be used. |
| `add.ts` | Applies the plan: checks licence, size and location evidence, downloads, converts to WebP, writes `content/<lang>/images.json`, sets `imageId` on tasks and culture notes, refreshes the credits. |
| `status.ts` | Coverage, licence mix, folder size, consistency checks (`--check`), what is still missing (`--todo`). Local files only. |
| `credits.ts` | Regenerates `public/media/CREDITS.md` from all manifests (`add.ts` does this too). |
| `plans/<lang>.json` | Your worksheet: Commons file, caption, alt text, where it goes, whether you have looked at it, what you rejected and why, what cannot be illustrated. The manifest is built from it. |

## The workflow

1. **See what needs a picture:** `status.ts fr --todo`.
2. **Find candidates**, cheapest first (`--brief` gives one line per file):
   ```
   search.ts --cached "poutine|La Banquise" --country CA --located      # local cache only: no requests
   search.ts --lang fr --leads "CA=fr:Marché Jean-Talon|SN=fr:Gorée"    # lead image of many articles, 2–4 requests in all
   search.ts --lang fr --todo-leads                                     # same, from the articles each culture note cites
   search.ts --lang fr --located --articles "CA=en:Poutine|CA=fr:Poutine (plat)" --terms "Québec,Montréal"
                                                                        # every photo those articles use, located ones only
   search.ts --lang fr --country BE --category "Maison Antoine"         # a Commons category, one request
   search.ts --cats "Stop signs in Q"                                   # which categories exist? (case-sensitive prefix)
   search.ts --lang fr --country SN --query "car rapide Dakar"          # full-text search: usually "too busy"
   ```
   `CA=` in front of an article checks that row against Canada. `--sheet name --pick 2,5,7`
   builds a numbered contact sheet under `.cache/images/sheets/` to open with the Read tool.
3. **Plan it.** Add an entry to `plans/<lang>.json` (or `add.ts <lang> --title … --id …`):
   ```json
   {
     "id": "marche-jean-talon",
     "title": "File:Marché Jean-Talon 05-11-2024.jpg",
     "country": "CA",
     "place": "Marché Jean-Talon, Montréal",
     "caption": "Marché Jean-Talon, Montréal",
     "alt": "(write this after looking)",
     "depicts": ["market", "fruit", "vegetables"],
     "evidence": ["Jean-Talon", "Montreal"],
     "for": ["task:fr:market-jean-talon"],
     "looked": false
   }
   ```
   `evidence` is optional: place names, as Commons spells them, to look for in the file's
   categories and description. Without it the parts of `place` and the country's names are used.
4. **Apply:** `add.ts fr` (or `--only id,id`). New files land in `public/media/fr/<id>.webp`.
   A file is refused if its licence is not in `IMAGE_LICENSES`, it is under 1000 px wide, it is
   not a photograph, it has no author, or there is **no location evidence**: coordinates inside
   the country, a category chain naming the place, or a description naming it. Coordinates in
   another country always refuse the file. The evidence is printed: read it.
5. **Look.** Open each new WebP with the Read tool. Does it show what the caption says? Is the
   signage in the right language and script? Is anything off? Write `alt` from what you see. Then
   ```
   add.ts fr --looked marche-jean-talon,goree
   add.ts fr --reject poutine --reason "plate photographed in Paris"
   ```
   Until an image is marked as looked at it is **not** in the manifest and nothing points at it.
6. **Finish:** list what cannot be illustrated under `unillustrated` in the plan, then
   `status.ts fr --check` and `pnpm validate:content fr`.

`add.ts` can be run again at any time: finished images are skipped, nothing is downloaded twice,
and a second run changes nothing. It rewrites the plan file only when you pass `--looked`,
`--reject` or `--title`, so do not edit the plan by hand while such a run is in progress.
`add.ts fr --prune` removes images that are no longer in the plan.

## What the tools enforce or assume

- **Same country.** `for` targets must be set in the image's country. Same city is better.
- **Ids are permanent.** `id` becomes `img:<lang>:<id>` and the file name. Do not rename.
- **Content files.** Only the `imageId` line of an entry is inserted, changed or removed; the
  rest of the file is left byte for byte, so other agents can edit its text at the same time.
- **Output.** WebP inside 1000 × 1250 px, quality 76 (down to 64 for very busy pictures),
  metadata stripped. Originals of 1000–1280 px come out 960 px wide (see below).
- **Licences.** Country ports ("CC BY 3.0 br") are recorded under the base name with the port's
  own deed URL. GFDL-only, CC BY-SA 1.0, IGO variants, NC and ND are refused.
- **Evidence is word matching, so it can be fooled.** Categories such as "Cuisine of Senegal"
  or "Men of Brazil in 1890" are ignored on purpose: they say what something is, not where the
  photo was taken. A description like "traditional snack from Minas Gerais" still matches; when
  that is the only evidence, do not use the file.
- **Coordinates** are checked against Natural Earth 1:50m outlines (fetched once into
  `.cache/images/geo/`). Within 5 km of another country the answer is "border": no evidence
  either way (Geneva, Iguaçu Falls…).

## Being a polite client (read before a long run)

- The User-Agent is generic, without contact details, so Wikimedia allows only about **10
  requests a minute per address**, and from shared cloud addresses about every second request is
  answered `429`. The tools wait as long as `Retry-After` says (30–50 s) and try again. One
  request can take a minute: batch your questions and run them in the background.
- **Make each request count.** `--leads` and `--articles` cover 50 articles per request;
  `--category` is one request; details cost one request per 40 files. Avoid loops of `--query`.
- **Full-text search is unreliable** for unidentified clients ("search is too busy").
- **Originals cannot be downloaded** ("429, use thumbnails"). The tools fetch Wikimedia's
  standard renderings only: 1280 px, or 960 px when the original is 1000–1280 px wide.
- All processes share one pace per host through `.cache/images/pace/`. Several curators can work
  at once; running more processes does not make anything faster.
- Everything is cached under `.cache/images/` (git-ignored). Repeating a search or an `add`
  costs nothing; `--cached` searches what every curator has already looked up; `--refresh` asks
  again.
- Settings: `IMAGES_USER_AGENT` (the owner may supply a User-Agent with a project URL or contact
  address of their choosing, which Wikimedia then allows 200 requests a minute),
  `IMAGES_API_INTERVAL_MS`, `IMAGES_MEDIA_INTERVAL_MS`, `IMAGES_CACHE_DIR`, `IMAGES_TODAY`.

## Lessons from French and Portuguese

- **Places are easy, food is hard.** A place's lead image is usually a good, well-categorised
  photo of exactly that place. A dish's article shows it photographed all over the world:
  use `--articles … --located`, and expect to leave some dishes without a picture.
- **About one picture in five fails the look.** So far: a stranger filling the foreground,
  posed portraits, children in the front row, watermarks and signatures in a corner, haze, flash
  snapshots, military vehicles in a street scene, "views of X" where X is not visible, and titles
  that promise a dish but show its dough.
- People: performers on stage, athletes in a race and crowds at a public festival are fine; a
  recognisable private person who is the subject of the picture is not.
- In listings, `★quality` / `★featured` mark community-assessed pictures, `ev:coor+cate` shows the
  evidence already found, `@border` means the coordinates are too close to another country.
- Tests: `pnpm exec vitest run scripts/images`; types: `pnpm exec tsc --noEmit -p tsconfig.node.json`.
