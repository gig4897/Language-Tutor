# Pre-recorded audio

The fixed lesson material — sound pairs, script examples, set phrases, checkpoint sentences — is
recorded once with a text-to-speech service and shipped in `public/audio/`, so the listening
drills work on a device that has no voice for the language (often Bengali and Hindi) and in more
than one voice everywhere (high-variability training needs several). Stories and conversations
are not recorded; they are spoken by the device or the learner's own provider.

**The audio is machine-generated and is not open-licensed.** Read `public/audio/NOTICE.md`.

```
pnpm exec tsx scripts/audio/plan.ts [lang …] [--list|--json]     # what would be recorded; no network
pnpm exec tsx scripts/audio/plan.ts [lang …] --delta [--list]    # what this round adds and leaves behind
NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [lang …] [--only pair,symbol] [--dry]
NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [lang …] --delta [--limit N] [--dry]
NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/verify.ts [lang …] [--controls] [--no-stt] [--only pairs|others]
NODE_USE_ENV_PROXY=1 pnpm exec tsx scripts/audio/record.ts [--delta] --redo .cache/audio/verify/redo.json
pnpm exec tsx scripts/audio/build.ts [lang …]                     # writes public/audio/<lang>/
pnpm exec vitest run scripts/audio                                # 83 tests, no network
```

The API key never appears here: requests carry a placeholder header that the sandbox proxy
replaces. Outside that sandbox, put a proxy or your own header injection in front of `fetch`.

| File | What it does |
| --- | --- |
| `lib/config.ts` | The cap, the model, the settings, the voices (ids from the voice library listing), the carrier |
| `lib/content.ts` | Reads the four authored files **from a frozen commit** (`CONTENT_COMMIT`), not the working tree |
| `lib/plan.ts` | Pure planner: clips, voices, requests, characters; keeps the voices a text already has, closes a category to new recordings |
| `lib/delta.ts` | Pure: what a round adds to the round before (new, corrected), the order to record it in, and the orphans it leaves |
| `lib/current.ts` | The plan every script uses: content at `CONTENT_COMMIT` + what is already recorded (take cache, published manifests) |
| `lib/ledger.ts` | Counts every character before it is sent; refuses to pass the cap |
| `lib/elevenlabs.ts` | The two HTTP calls (speech, transcription), retries, a concurrency pool |
| `lib/media.ts` | ffmpeg: decode, measure silence and speech, cut on frame boundaries, join clips |
| `lib/check.ts` | Pure judgements: mechanics, transcript match, the pair contrast test, which pair clips ship |
| `lib/manifest.ts` | Pure manifest builder (validated against `zAudioManifest`) |
| `pilot.ts` | The pilot runner; its clips and results stay in `.cache/audio/pilot/` |

Everything intermediate lives in `.cache/audio/` (git-ignored): raw takes (`clips/`), rejected
takes, trimmed files (`final/`), verification state (`verify/`), the ledgers.

## What is recorded

The plan is frozen to the content at commit `f74c028` (see `lib/content.ts`): phrases added to
`content/` later are not recorded until they have been reviewed and the extra characters agreed.
There have been two rounds: the first from the content at `fbb2572`, the second from `f74c028`,
which added the intermediate (B1–B2) set phrases.

To record newer content, move `CONTENT_COMMIT` to the new commit and `RECORDED_COMMIT` to the one
it replaces, then `plan --delta` → `record --delta` → `verify` → `record --delta --redo` →
`build`. A text that is already recorded keeps its voice and is never requested again; only the
difference is sent, in this order if the budget runs short: new set phrases, corrected set
phrases, script examples and symbols, sound pairs. A clip whose text is gone from the content is
removed by the build with its manifest entry — except a checkpoint sentence, which stays.

| Category | What | Voices |
| --- | --- | --- |
| `pair` | both words of every sound pair | all three (ar: the three standard-Arabic voices) |
| `symbol` | a script unit's own symbol — letters, vowels, consonants, characters, numerals only | one, rotating by unit |
| `example` | every script unit's example words | one, rotating by unit |
| `chunk` | every set phrase | one, rotating by phrase |
| `imitation` | the checkpoint sentences of the first round — **closed**: no new sentence is recorded | one, rotating by sentence |

The periodic checkpoint is being retired from the product, so `imitation` is closed to new
recordings (`NO_NEW_RECORDING` in `lib/config.ts`): the planner leaves out any checkpoint
sentence that has no recording, `--redo` never takes one again, and the build never removes one.

Not recorded on their own: diacritics, vowel signs, tone marks, spelling rules, pinyin initials
and finals, Han components, conjuncts — their example words carry the sound. A text is recorded
once per voice however many places use it. The key is `audioKey(text)` of the text exactly as the
app passes it to `speak`; what is sent has the dotted circle (U+25CC) removed and `" / "` read as
a comma. Arabic strings go to a voice of their own variety (`msa` or `egy`).

Plan: 5,356 requests, 37,089 characters (first round 4,927 requests, 30,136 characters; second
round 429 requests, 6,953 characters — all of them new set phrases: zh 60, hi 60, es 60, ar 64,
fr 65, bn 60, pt 60. Between the two commits nothing changed in the sound pairs, the script
units, the checkpoint sentences or the text of an older phrase, so nothing was corrected and no
clip was orphaned).

## Budget

Hard cap: **46,000 characters**, pilot, failed requests and retries included (40,000 for the
first round; raised by the owner for the second). Used: **42,431** (probe 6 · pilot 1,077 ·
first takes 37,109 · second and third takes 4,239) in 6,887 requests; 3,569 are left.
The ledger (`.cache/audio/ledger.json`) is written before each request leaves.

| Round | Characters | Requests | Of which retakes |
| --- | --- | --- | --- |
| First (pilot included) | 35,421 | 6,451 | 4,182 characters |
| Second (intermediate phrases) | 7,010 | 436 | 57 characters (7 requests) |

Credits are not characters. On this plan `eleven_v4` charged 0.4 credits per character with a
minimum of one credit per request (one French voice, Koraly, charged 1.0, and about 0.9 in the
second round). First
round: speech cost 15,975 credits; the round-trip check used ElevenLabs speech-to-text (about
15,560 seconds of audio, roughly 8,400 credits — about 0.54 per second); account usage went
from 35 to 24,401. Second round: speech cost 3,004 credits (as the response headers reported);
938 seconds of audio were transcribed; account usage went from 24,401 to 27,679, so 3,278
credits in all and about 274 for the transcription (about 0.29 per second this time; the
figure `verify.ts` prints is an estimate at the first round's rate).

A recording run gives up at once if the service refuses outright (401, 402, 403 — no credit, no
permission) or five requests fail one after another: every request sent is counted in the
ledger whether or not it is answered.

## What the pilot showed

Four or five short, hard, isolated words and one phrase per language, voice 0, bare text. Each
clip was transcribed plainly, and again with the two words of its pair as key terms; the count
below is the second, kinder reading (a homophone such as *vingt* for *vin* counts).

| Model | Languages | Words recognised | Credits / character | Notes |
| --- | --- | --- | --- | --- |
| `eleven_v4` | all seven | 22 of 26 | 0.4 | mostly 0.3–0.65 s words, 0–130 ms lead-in, takes `language_code` — **chosen** |
| `eleven_v3` | all seven | 21 of 26 | 0.4 | unstable: "no", "perro", "come", 马 ran to 1.0–1.4 s (drawn out) |
| `eleven_multilingual_v2` | no Bengali | 16 of 22 | 0.4 | no `language_code`; Mandarin 四 was heard as 是, French *tu* / *tout* both missed |
| `eleven_flash_v2_5` | no Bengali | 16 of 22 | 0.2 | plain transcripts much the worst ("Gulp" for قَلْب, "Paulo" for *pau*) |

This is a small sample; what decided it was that only v3 and v4 speak Bengali, that v3 drew
short words out, and that v4 was the only model to get the Mandarin tone pair 麻 / 马 and all
four Mandarin words right. Every request costs at least one credit.

Settings: stability 0.75, similarity 0.75, style 0, speaker boost on, `language_code` set, seed
11 (plus one per retake), `mp3_22050_32`. All three voices per language were then tried in
`eleven_v4`: no fillers, no English readings of short Latin-script words ("no", "come", "pau").

**The carrier.** A lone word gives the model nothing to go on. The four hardest Mandarin tone
pairs (妈/骂, 八/爸, 汤/烫, 白/百) failed the contrast test in all twelve pair-voices when sent
bare, and still 0 of 12 with a full stop added. Sending the same one-character text with a spoken
context as `previous_text` / `next_text` — "请跟我读：" … "。再读一遍。" (Repeat after me: … .
Once more.) — passed 8 of 12. The context is not spoken and not billed, and nothing has to be cut
from the audio. First takes are bare; a take that failed verification is recorded again with the
carrier (isolated words only) and the next seed. Now and then the model speaks a scrap of the
context; the checks catch it. The carrier for each language is in `lib/config.ts`.

## How clips are checked

Nobody has listened to these clips. Every clip — not a sample — was checked by machine:

1. **Mechanics** (ffmpeg). Decodes; has speech; speech length plausible for the text; no long
   hole. More than 120 ms of lead-in or 450 ms of tail is cut off on MP3 frame boundaries (no
   re-encoding): 60 clips were trimmed, 41 takes were rejected (second round: 7 trimmed, none
   rejected).
2. **Sound pairs: the contrast test.** The two words are played to the recogniser one after the
   other, in both orders, in each voice. A voice passes only if both come back as *a, b* and
   *b, a*. A recogniser that cannot hear the difference writes the same word twice, and one that
   prefers a word or an order cannot pass both. First with no help; if that fails, again with
   the two words as key terms (so it can spell a rare word). **Control:** the same clip twice;
   if the recogniser then writes two different words, that pass is withdrawn. Every pass that
   needed key terms was controlled (15 of 344 withdrawn, 9 of them Arabic); of the unaided
   passes one pair in ten was sampled (0 of 30 fooled).
3. **Pairs that ship.** A pair is kept only if both words pass in at least two voices. Both
   words of a kept pair ship in exactly the same voices, and a word that belongs to a dropped
   pair ships nothing — otherwise a drill would play one word recorded and the other in the
   device's voice, and the voice alone would give the answer away. This costs 12 pairs that
   passed but share a word with a dropped pair (`settlePairs(…, cascade = false)` would keep
   them; only safe once the drill itself checks that both words are recorded).
4. **Everything else.** Clips of one voice are played in short lists (a recogniser is far better
   at a list than at one isolated word) and each clip's words, taken by timestamp, are compared
   with its text by the app's own answer checker (`normalizeAnswer` / `compareAnswer` from
   `src/lang`); Mandarin also passes on a homophone of the same tone. A clip that fails in a list
   is heard once more alone. An English loan written in Latin letters ("Doctor" for डॉक्टर) is
   asked for again with the expected words as key terms (11 clips passed that way). A sentence
   may pass on a near miss; a single word may not.

The recogniser is ElevenLabs Scribe v3 (`scribe_v3`), with the language given and numbers
written as words.

### Results

Files shipped / planned, after up to three takes (both rounds):

| | pairs | symbols | examples | phrases | sentences | all | pairs kept |
| --- | --- | --- | --- | --- | --- | --- | --- |
| zh | 289 / 357 | 98 / 101 | 343 / 347 | 158 / 160 | 29 / 30 | 917 / 995 | 54 / 64 |
| hi | 248 / 360 | 48 / 62 | 226 / 238 | 155 / 159 | 27 / 28 | 704 / 847 | 43 / 62 |
| es | 305 / 315 | 13 / 14 | 79 / 81 | 157 / 157 | 30 / 30 | 584 / 597 | 53 / 54 |
| ar | 384 / 438 | 37 / 47 | 136 / 139 | 162 / 163 | 30 / 30 | 749 / 817 | 67 / 74 |
| fr | 221 / 348 | 3 / 4 | 97 / 98 | 164 / 165 | 29 / 29 | 514 / 644 | 44 / 64 |
| bn | 182 / 318 | 40 / 57 | 255 / 260 | 158 / 160 | 30 / 30 | 665 / 825 | 34 / 56 |
| pt | 304 / 348 | 3 / 5 | 89 / 89 | 160 / 160 | 29 / 29 | 585 / 631 | 52 / 58 |
| **all** | 1,933 / 2,484 | 242 / 290 | 1,225 / 1,252 | 1,114 / 1,124 | 204 / 206 | **4,718 / 5,356** | **347 / 432** |

4,718 files, 20.5 MB (first round 4,292 files, 17.6 MB; second round 426 files, 2.9 MB). A
phrase that is also a script example is counted once, under the example. Pair-voices that passed
the contrast test (of those tested; in brackets,
without key terms in both orders): zh 163/192 (100) · hi 138/186 (102) · es 158/162 (141) ·
ar 199/222 (138) · fr 138/189 (82) · bn 113/168 (71) · pt 155/172 (101).

#### The second round: intermediate set phrases

429 phrases were recorded once each, in the voice the rotation gave them (Arabic: 58 Egyptian
phrases in the two Egyptian voices, 6 standard ones in the three standard voices). 425 passed on
the first take; the 4 that failed were recorded again, 3 of those a third time. **426 ship; 3 do
not** (the app uses the device's voice for them):

- **zh** 有点儿像…，但是… — written down three times as 有点像，但是; the recogniser may simply
  not write the 儿, but the clip could not be confirmed.
- **ar** صحيح، … (Egyptian) — all three takes say a word after it (heard: صحيح، ده).
- **fr** Attends, … — all three takes say a word after it (heard: "Attends, Dar", "deux", "bar").

Of the 426, the recogniser's text matched exactly for 407; 18 passed on a near miss, which a
sentence may (a single word may not), and 1 on a spelling variant. The 19 transcripts were read
(the transcripts, not the audio): each is another spelling of the same or nearly the same
sound — Hindi यह / ये, न / ना, बिलकुल / बिल्कुल, दुःख / दुख and a missing nukta (9); Bengali
কী / কি, বাহ্ / বাহ, লাগল / লাগলো (5); French *irais* / *irai*, *trompé* / *trompée*,
*exprimé* / *exprimée* (3); Egyptian مخدتش / ما خدتش and فاهمني / فهمني (2). In one Spanish list
the recogniser's timing put the first word of "¿A qué te refieres?" on the end of the phrase
before it; both clips were heard again alone and matched exactly.

176 of the 429 intermediate phrases are frames with "…" in them ("Lo que quiero decir es
que…"). The model sometimes makes up a word to follow the dots — that is what the rejected
Arabic and French clips do, in all three takes. For the other 173 the recogniser wrote nothing
that is not in the text, and they ship; but a short, quiet extra syllable is exactly what a
recogniser might leave out, so these frames are the part of this round most worth a human ear.

Set phrases with no clip, both rounds (10): **zh** 便宜一点儿吧。, 有点儿像…，但是… · **hi**
सॉरी।, टेंशन मत लो।, बिल ले आइए।, हेलो, कौन बोल रहा है? (English loans the recogniser writes in
Latin letters) · **ar** صحيح، … · **fr** Attends, … · **bn** সরি!, বাহ্!

Pairs **not** shipped (the app falls back to the device's voice for both words):

- **zh** (10): tone 2/3 拿/哪, 鱼/雨; tone 1/4 一/亿, 飞/费; 张/江; 脏/张; 五/雨; -n/-ng 分/风, 近/静, 信/姓
- **hi** (19): काट/काठ; जूठा/झूठा, डाल/ढाल; dental/retroflex आता/आटा, तीन/टीन, साथ/साठ, काता/काटा, दाल/डाल, दस/डस, दूब/डूब, धुलाई/ढुलाई; r/flap मोर/मोड़, दौर/दौड़, पर/पड़, पड़ना/पढ़ना; nasal है/हैं, थी/थीं, सास/साँस, काटा/काँटा
- **es** (1): hacia/hacía
- **ar** (7): زِنَة/زِينَة; doubling ذَكَرَ/ذَكَّرَ, خَرَجَ/خَرَّجَ, وَصَلَ/وَصَّلَ; هَال/حَال; فِتْنَة/فِطْنَة; مَحْذُور/مَحْظُور
- **fr** (20): rue/roue; le/les, de/des, ce/ces, me/mes, te/tes, se/ses; queue/cou; banc/bon, rang/rond, dent/don; banc/bain, rang/rein; é/è les/lait, mes/mais, des/dès, pré/près, parlé/parlait, fée/fait; bon/bonne
- **bn** (22): গা/ঘা, দান/ধান, বাত/ভাত, ডাকা/ঢাকা; তাকা/টাকা, তিন/টিন, দান/ডান; জ্বর/জোর, চর/চোর, পড়া/পোড়া; r/flap পরা/পড়া, সারি/শাড়ি, চরা/চড়া, জোর/জোড়, মরা/মড়া; nasal কাটা/কাঁটা, বাধা/বাঁধা, কাদা/কাঁদা, তার/তাঁর, কাচা/কাঁচা, ফোটা/ফোঁটা, গা/গাঁ
- **pt** (6): vi/vim, ri/rim; sesta/cesta; pode/pôde; asa/assa, lousa/louça

### What this does and does not show

- **A pass means a recogniser told the two words apart, in both orders, in that voice.** It does
  not mean a native speaker would call the clip a good model of the sound. The recogniser is a
  language model as well as an ear: it leans toward likely words.
- **A fail is not proof the clip is wrong.** Many dropped pairs are ones the recogniser may simply
  be unable to hear in isolation: Hindi and Bengali dental against retroflex, tap against flap
  and nasal vowels; French é against è and le against les (close to homophones for many
  speakers, and in this synthesis); Mandarin single-syllable tones. Whether the synthesis or the
  recogniser is at fault, the pair is not shipped.
- **Tones.** Mandarin tone pairs in two-syllable words passed 8 of 8, mostly unaided.
  Single-syllable tone pairs are where the synthesis was least reliable (see the carrier); 12 of
  16 now ship, on recogniser evidence only — no pitch analysis was done. Treat these as the
  weakest part of the set and the first to put in front of a native speaker.
- **Arabic doubling and vowel length.** These differ only in vowel marks, which a recogniser
  rarely writes; the comparison relies on key terms, and the control withdrew 9 such passes. The
  ones that remain passed the control, but this is thin evidence.
- **Same spelling, different reading.** A round trip through text cannot catch a wrong reading
  that is spelled the same: a Mandarin character read with its other pronunciation, a
  Latin-script word read as English. The model was given the language code and nothing in the
  pilot suggested this, but it was not ruled out clip by clip.
- **Single letters.** A letter said alone is hard to verify; most that could not be confirmed
  were dropped (Hindi 14 of 62, Bengali 17 of 57, Arabic 10 of 47).
- **Egyptian Arabic** clips were checked against their unvowelled text only; the recogniser does
  not show whether ج was said as g or ق as a glottal stop.

If a clip is wrong, delete its file name from the language's `manifest.json` (replace it with
`null`): the app then uses the device's voice for it.

## At run time

`src/speech/recordedTts.ts` looks up `audioKey(text)` in `/audio/<lang>/manifest.json` (fetched
once; a missing manifest means "no recordings"), picks the file for the requested voice index
among the voices that recorded that clip, fetches it with a plain GET and plays it through the
hub's shared audio element. Anything not recorded is spoken as before.
