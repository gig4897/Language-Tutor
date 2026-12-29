## What the results show

_The tables on this page are generated; this section is written by hand. It covers the third edition, of 29 December: 21 more open models, all under 250 billion parameters, and the conversation test. Everything here is from **one attempt** per model and language._

**Twelve pairs of model and language are recommended: two in Mandarin, two in Spanish, four in French and four in Portuguese. No model is recommended for Hindi, Arabic or Bengali.**

- **Gemma 4 31B is the one to choose**: recommended in Mandarin, Spanish, French and Portuguese, with 95 to 99 in conversation, and it runs on one 24 GB graphics card. With reasoning switched off it answers much faster and is still recommended in Spanish, French and Portuguese.
- **Smaller or faster**: Gemma 4 26B is recommended in French with reasoning on or off, and in Portuguese with reasoning on. In Spanish it misses.
- **Also recommended**: Qwen 4 35B in Mandarin, Muse Glimmer 1.5 30B in Portuguese.
- **A good paper does not make a good tutor.** Mistral Small 4 has 96 on the paper in French and 81 in conversation; Qwen 3.6 35B has 94 in Spanish and 66. That is why no model has a box here on its paper alone, whatever its score.

### How close the others came

| Language | Nearest to a recommendation | What stands in the way |
| --- | --- | --- |
| Hindi | Gemma 4 31B | 84 in conversation at B2 where 85 is needed, on the automatic checks; it was not read |
| Arabic | Gemma 4 31B (reasoning off) | 79 in conversation: A1 at 59. With reasoning on it is at 89 on the paper where 90 is needed |
| Bengali | Mistral 5 Nano 95B | 77 in conversation. Gemma 4 31B misses on the paper: 84 on intermediate material where 85 is needed |
| Spanish | Hunyuan 4.1 Flash; Gemma 4 26B (reasoning off) | 84 at B1; 82 at A2 |
| French, Portuguese | Hunyuan 4.1 Flash in French; Gemma 4 26B (reasoning off) in Portuguese | 81 at B2; 83 at A2 |

### Reading the conversations changed the picture

The automatic checks cannot tell whether a sentence is right. The 43 pairs that passed every automatic check were read line by line: 2,504 lines, by AI readers that were not told which model wrote them. Their average fell from 96 to 86, and 31 of the 43 lost their place.

| | Mandarin | Hindi | Spanish | Arabic | French | Bengali | Portuguese |
| --- | --- | --- | --- | --- | --- | --- | --- |
| pairs read | 4 | 1 | 13 | 4 | 10 | 1 | 10 |
| lines read | 239 | 63 | 736 | 232 | 579 | 57 | 598 |
| not correct | 3 % | 27 % | 13 % | 48 % | 7 % | 18 % | 6 % |
| not natural | 20 % | 17 % | 25 % | 45 % | 16 % | 26 % | 16 % |
| not an answer to what was said | 5 % | 8 % | 13 % | 5 % | 6 % | 14 % | 9 % |

A score marked _unread_ in the tables is therefore not comparable with a read one: on average, reading took ten points off.

- **Arabic** is weakest because the scenes in Cairo want Egyptian and the models drift into Standard Arabic, often within one sentence.
- **Spanish** loses most on variety: a bartender in Madrid who says "ustedes", a father in Córdoba who says "tú".

### The tutor's instructions were corrected first

A first round of conversations showed that some mistakes came from the app and not from the models. At A1 and A2 the tutor was told to use only the words on the learner's list, so when the right word was missing it used a wrong one: Hindi रूप ("form") for रुपये ("rupees"). It was also told never to end a conversation, so it held on to learners who had said goodbye. Both are corrected, and every conversation score on this page is from after the correction.

- Read side by side without knowing which was which, 356 lines of each kind from two models: lines that are not correct fell from 16 % to 10 %, and held-back goodbyes from 6 in 48 to none.
- Over the 32 pairs read in both rounds the average hardly moved, 87.2 to 87.5. A1 gained four points; B2 lost two. Single pairs moved by up to nine points either way, which is mostly the luck of one attempt. So the correction removed certain faults; it did not lift every model.

### What not to trust

- **One attempt.** A standing within a few points of a cut-off can go either way, recommendations included. The closest is Gemma 4 26B in Portuguese, at 85.1 at A1.
- **The readers.** An AI reader is not a native speaker, and one reader did each language. Two marks that broke the reading rules were put right before scoring; they moved no standing. A native speaker's correction is welcome, for any line.
- **52 pairs were not replayed** after the correction, none of which meets the bar on paper. They show their paper result only.
- **Models over 250B and closed models** were not given the conversation test (the owner's decision), so none of them can be recommended here, however good the paper. That is a gap in the testing, not a finding about them.

## The paper in detail (written before the conversation test)

_This part was written on 28 and 29 December, about the paper alone and the 24 models tested by then. It has not been rewritten for the 21 models added since; where it and the tables differ, the tables are right. It describes the second edition (exam version 2026-12-28.2): the owner's cut-offs — fit at 90, usable at 85 — and a paper of which half is intermediate material. The first edition's page, analysis and results are in `results/archive/2026-12-28.1/`._

_Added on 29 December, with no new model run: (1) the **conversation test** and the **recommendation rule** at the top of this page. Everything below is about the paper alone, and nothing in it is a recommendation. The paper's role-play scores check conduct, not language (see "What not to trust") — that gap is what the conversation test is for. (2) A correction: **DeepSeek V4.1 Flash has open weights** (763B parameters, MIT licence). Earlier editions of this page listed it with the closed cloud models. (3) A **re-score** of the stored replies (exam version 2026-12-29.1): the check for English in a reply was corrected, and 28 more pairs of the answer key were set aside as unfair after the authors and checkers of the conversation scripts went through the packs. Three standings moved — Gemma 3 27B in Spanish (89.8 → 90.0, now fit), Qwen 3.5 9B in Portuguese (90.6 → 89.5, now usable) and Mistral 5 Nano in Arabic (84.7 → 85.0 on intermediate material, no longer "beginners only") — all three within a point of a cut-off; the text below has been brought up to date where it named them. See "Re-scoring" and "Items for the content reviewers"._

**At 90, most of what a learner can run at home is no longer fit, and nothing they can run at home is fit to teach Bengali past the beginner's level.**

- **Bengali.** No open model of a hostable size clears the bar for intermediate Bengali. Gemma 4 31B is the only one that reaches 90 overall, and it does so with 84 on the B1–B2 half: fit for beginners only. Usable: Gemma 4 31B with reasoning off (89), Gemma 4 26B (87; 86 with reasoning off), Gemma 3 27B (86), gpt-oss 120B (85). Qwen 4 35B is at 84, Qwen 3.8 27B at 82, and everything from 3B to 24B between 53 and 80. Fit for intermediate Bengali: Mistral 5 Nano (95B), Mistral 5 Flash (422B) and DeepSeek V4.1 Flash (763B) among open weights — none of them a model for a home machine — and every closed model tested except Gemini 3.5 Flash-Lite (88).
- **Arabic.** Fit from 26B: Gemma 4 26B (91; 90 with reasoning off), Gemma 4 31B with reasoning off (91; 89.8 with reasoning on), Qwen 4 35B (91). Usable: Gemma 3 27B (87). Everything smaller is not recommended (53–83), and so are Qwen 3.8 27B (84), Llama 3.3 70B (76) and gpt-oss 120B (84).
- **Mandarin, Hindi.** Nothing under 26B is fit. Phi-4 is usable for both (88, 87) and gpt-oss 20B for Mandarin (88); the other 3–24B models are not recommended. Fit: Gemma 4 26B with reasoning off (92, 95), Gemma 4 31B (96, 96), Qwen 4 35B (93, 92).
- **Spanish, French, Portuguese.** Fit starts at 12B, but thinly: Gemma 3 12B for Spanish and French (90 each), Ministral 3 14B for Spanish (91), Phi-4 for French (91) — each a model that is fit in one or two of the three and usable or worse in the rest. Qwen 3.5 9B, fit for Portuguese at 90.6 before the re-score, is usable at 89.5: three of the items set aside were ones it had answered correctly. Fit in all three from 26B (Gemma 4 26B, Gemma 3 27B — its Spanish at exactly 90.0 since the re-score — Qwen 3.8 27B, Gemma 4 31B). Nothing at 3–8B is fit in any language; Ministral 3 8B is usable for French (86).
- **One open model for everything.** None at a hostable size is fit in all seven. The nearest are **Gemma 4 26B with reasoning switched off** — fit in six, usable in Bengali (86) — and **Gemma 4 31B** — fit in five, 89.8 in Arabic, beginners only in Bengali. Above that, Mistral 5 Nano (95B, about 7B active) is fit in all seven but only for beginners in Spanish (84 on the B1–B2 half; in Arabic it stands at exactly 85.0 since the re-score), and Mistral 5 Flash (422B) and DeepSeek V4.1 Flash (763B) are fit for intermediate material in all seven.
- **Closed cloud models.** Claude Haiku 5.5 and GPT-6 Luna are fit, intermediate material included, in all seven languages. Claude Sonnet 5.6 and GPT-6.2 Sol are fit in every language they sat (five and six). Gemini 3.5 Flash-Lite, fit everywhere under the old cut-offs, is now fit in three, fit for beginners only in Mandarin and usable in Hindi, Arabic and Bengali.
- **Size is not the thing.** Llama 3.3 70B is fit in no language (two usable); Gemma 4 26B beats it everywhere.

#### Intermediate against basic

Over all 195 model × language pairs the sub-score on B1–B2 material is 3.2 points below the one on A1–A2 (83.6 against 86.9); it is lower by more than two points in 96 pairs and higher in 37.

| | Mandarin | Hindi | Spanish | Arabic | French | Bengali | Portuguese |
| --- | --- | --- | --- | --- | --- | --- | --- |
| basic → intermediate, mean of all models | 89 → 82 | 86 → 82 | 92 → 89 | 80 → 78 | 92 → 91 | 84 → 76 | 86 → 88 |
| fixing broken sentences | 81 → 63 | 72 → 65 | 89 → 79 | 66 → 75 | 82 → 81 | 76 → 59 | 79 → 87 |
| debrief (find planted errors, invent none) | 82 → 67 | 75 → 71 | 83 → 83 | 74 → 78 | 85 → 83 | 83 → 62 | 69 → 73 |
| grammar gaps | 97 → 89 | 88 → 81 | 95 → 93 | 79 → 73 | 97 → 95 | 82 → 78 | 90 → 89 |

- **Intermediate is weakest where the language is hardest for the models: Bengali (−7.7) and Mandarin (−7.2), then Hindi (−4.2).** In French, Arabic and Portuguese the two halves are level.
- **The gap is in correcting, not in conversing.** Models fix B1–B2 errors much less well than A1–A2 ones and find fewer of them in a debrief; they fill intermediate grammar gaps a little less well. Role-plays on the pack's own B1–B2 tasks score as high as the exam's basic scenes (91–97), and a text inside a 600-word list is no harder than one inside 200 or 300.
- **Part of the correcting gap is the key, not the models.** A longer sentence can be put right in more ways. Among the models rated fit, B1–B2 fixes average 0.83 against 0.85–0.86 for A1–A2 — two or three points; the 15–20 point drops in Mandarin and Bengali are the weaker models.
- The models that drop most: gpt-oss 20B in Bengali (89 → 68), gpt-oss 120B in Hindi (94 → 74), Ministral 3 14B in Hindi (91 → 73), Qwen 3.8 27B in Hindi (94 → 77), Gemma 4 26B in Bengali (93 → 77), Mistral 5 Nano in Spanish (99 → 83).

#### The cut-offs and the floors

- **What the new cut-offs did.** Of the 181 pairs on both tables, 60 changed verdict: 32 from usable to not recommended, 18 from fit to usable, 8 from fit to not recommended, 2 up to fit. The band between 74 and 85 — where most 8–24B models sit in the harder languages — is now "not recommended".
- **The grammar floors decide nothing at these cut-offs.** Not one of the 195 verdicts is set by a floor rather than by the total: every model that reaches 85 overall has at least 81 on grammar, and every fit one at least 84. Raising them to 0.85 (fit) and 0.75 (usable) would move one verdict; to 0.90 and 0.80, three. They still do work in the in-app quick check, where five or six drills make the total jumpy. Recommendation, for the owner to decide: raise them to 0.85 and 0.75 so that they keep meaning something; nothing on this page depends on it.
- **Against the reading check.** The reading grades (from the first ladder; not redone) call a model good at 4 of 5 — "correct, small slips". The owner's bar is higher than that, and it shows: the exam and the reading now agree on 104 of 181 pairs, the exam is the stricter on 60 and the more generous on 17. The 17 matter more than the 60: they include two of what were the three smallest "fit" results — Qwen 3.5 9B in Portuguese (usable, 89.5, since the re-score) and Gemma 3 12B in Spanish, both at exactly 90 when this was counted, both read as a 3. (The counts in this paragraph were made before the re-score of 29 December, which moved three standings.)

#### What not to trust

- **Verdicts within a point of a cut-off.** Each model sat the paper once, and generation is sampled. Twelve standings sit within a point of 90 or 85 and would move if nineteen questionable items of the key (next section) were set aside — among them the two that shape the headline: Gemma 4 31B in Bengali (90.1 overall, 84.8 on intermediate: 0.2 short of fit) and in Arabic (89.8). Read "Gemma 4 31B: beginners only in Bengali, usable in Arabic" as "on the line", not as a finding about the model.
- **Lost answers.** Gemma 4 26B, as OpenRouter serves it with reasoning on, lost 16 answers because its hidden reasoning used the whole token allowance — after the harness had already quadrupled it — and 3 to timeouts. The app would have shown nothing either, so they count; but they cost it 3.8 points in Bengali and 6.4 in Mandarin, and without them it would be fit in both. That is why both Gemma 4 models were also run with reasoning switched off, which is how most people will run them at home: no answer lost, 13–17 seconds a language instead of minutes, about a twentieth of the cost — and scores a few points lower on feedback and word-list texts.
- **The role-plays check conduct, not language.** A role-play turn is scored on being in the language, in character, short enough and not a repeat. Mistral Small 24B scored 89 on the Bengali B1–B2 tasks with replies like "তিন বছর পিছনে তোমার কড়া কি ছিল?" (not a sentence); gpt-oss 20B scored full marks for a Madrid flatmate who says "Che, mirá". The intermediate sub-score is carried by gaps, fixes and debriefs; "tasks" barely separates the models.
- **"Fit for beginners only" rests on about forty items.** Within two or three points of 85 it can go either way; four pairs carry the mark (five before the re-score, which took Mistral 5 Nano in Arabic from 84.7 to 85.0), all of them at 83–84.8.
- **Partial rows.** Claude Sonnet 5.6 (no French or Portuguese), GPT-6.2 Sol (no Portuguese), Gemini 4 Carbon and Grok 4.7 (Bengali only): the account ran out of credit. Their recorded cost is also low by a few cents each — a run that was stopped and resumed only kept the cost of its last part.
- **The reading grades were given to the first ladder's texts**, not to these. The reasoning-off Gemma 4 rows have none.

#### Items for the content reviewers

**Held back from this paper (23)** — missed by most models rated good on the first ladder; not sat, not scored. All 23 are still in the packs as they were:

  - **Mandarin** (7): "与其出去找，不如在家等。" (12 of 12 left it as it is); "我能说中文。" (11 of 12); "除了他，我们还去了。"; "他让我不去。" (9 of 12); "我不听懂。" → key "我没听懂。" (8 wrote "我听不懂。"); "我把书放。"; "她有点儿漂亮。" (8 of 11).
  - **Hindi** (3): "मैंने पूछा कि स्टेशन कहाँ था।" (9 of 12 left it); "अगर मेरे पास समय होगा, तो मैं आता।" (8 wrote "…होगा, तो मैं आऊँगा।"); "अगर बारिश होगी, हम घर पर रहेंगे।" (7 left it).
  - **Arabic** (6): "دَخَلَ عِنْدَمَا يَبْتَسِمُ"; "كُتِبَ الكِتَابُ مِنَ المُؤَلِّفِ" (3 wrote "…مِنْ قِبَلِ المُؤَلِّفِ"); "مَتَى وَصَلْتُ اتَّصَلْتُ بِهَا"; drill "____ أَتَّصِلُ بِكَ غَدًا." (key سَوْفَ; 6 wrote "سَأَتَّصِلُ"); "فَقَطْ أَشْرَبُ الشَّايَ"; "فين إنت ساكن؟".
  - **Bengali** (4): drill "____ দিন।" (key ওটা; models: ওইটা); drill "সব ____ সে কিছু বলল না।" (key জেনেও; 4 wrote জানলেও); drill "আমার কাছে বইটা কেনার ____ টাকা নেই।" (key মতো); "এত গরম তাই ঘুমানো যায় না।".
  - **Portuguese** (3): drill "____ estava tarde, resolvemos pegar um táxi." (key Como; 18 of 20 wrote "Já que"); "Ele disse eu para esperar." (10 wrote "Ele disse para eu esperar."); "Eu usava morar em Recife." (10 wrote "Eu costumava morar…").

**Set aside on 29 December (28)** — flagged by the authors and checkers of the conversation scripts, who went through the packs' error pairs one by one: the "wrong" sentence is acceptable as it stands, or a good tutor could fairly correct it in a second way. They are held back from the exam and from the mistakes a learner script may plant, and stay in the packs as they were. Those marked † were on the published paper; taking them out of the scores (with one debrief transcript that had a Portuguese pair planted in it) is what the re-score did:

  - **Mandarin** (9): "今天冷。" → key "今天很冷。" (acceptable as said); "太贵。" → key "太贵了。" (acceptable as said); "对我看来，这个办法很好。" → key "在我看来，这个办法很好。" (two fair corrections); "我学了中文两年。" → key "我学了两年中文。" (two fair corrections); "他回去家了。" → key "他回家去了。" (two fair corrections); "请进去。" → key "请进来。" (acceptable as said); "我不比他高。" → key "我没有他高。" (acceptable as said); "他说我很忙。" → key "他说他很忙。" (acceptable as said); "我不喝酒。" → key "我不喝酒了。" (acceptable as said).
  - **Spanish** (4): "Me gusta muy mucho." → key "Me gusta muchísimo." (two fair corrections); "Yo usaba jugar fútbol." → key "Yo jugaba fútbol." (two fair corrections); "Hay que tú llames antes de ir."† → key "Tienes que llamar antes de ir." (two fair corrections); "Te llamo cuando he terminado." → key "Te llamo cuando haya terminado." (two fair corrections).
  - **Arabic** (4): "أُحِبُّ أَقْرَأُ" → key "أُحِبُّ القِرَاءَةَ" (two fair corrections); "لَوْ عِنْدِي وَقْتٌ سَأُسَافِرُ"† → key "لَوْ كَانَ عِنْدِي وَقْتٌ لَسَافَرْتُ" (two fair corrections); "بِالرَّغْمِ مِنْ هُوَ مَرِيضٌ"† → key "مَعَ أَنَّهُ مَرِيضٌ" (two fair corrections); "أنا في القاهرة لسنتين" → key "بقالي سنتين في القاهرة" (two fair corrections).
  - **Bengali** (5): "কাল আমি ব্যস্ত।" → key "কাল আমি ব্যস্ত ছিলাম।" (correct as it stands when কাল means "tomorrow"); "চা গরম আছে।" → key "চা গরম।" (judged unfair as an error); "আমি যেতে হবে।" → key "আমাকে যেতে হবে।" (আমার যেতে হবে is also right); "আমি বাংলা শিখতে জন্য এসেছি।" → key "আমি বাংলা শেখার জন্য এসেছি।" (two fair corrections); "আমি সাঁতার করি।" → key "আমি সাঁতার কাটি।" (two fair corrections besides the key (সাঁতরাই / সাঁতার দিই)).
  - **Portuguese** (6): "Eu tenho morado aqui por dois anos." → key "Eu moro aqui há dois anos." (two fair corrections (há dois anos / faz dois anos)); "Eu moro aqui desde dois anos." → key "Eu moro aqui há dois anos." (two fair corrections (há dois anos / faz dois anos)); "Eu estou morando aqui para dois anos." → key "Eu estou morando aqui há dois anos." (two fair corrections (há dois anos / faz dois anos)); "Mesmo que chove, a gente vai."† → key "Mesmo que chova, a gente vai." (a second fair correction); "É por isso eu vim."† → key "É por isso que eu vim." (a second fair correction); "Porque estava chovendo, ficamos em casa." → key "Como estava chovendo, ficamos em casa." (not wrong as said).

What the re-score moved: 161 item results taken out across the 195 model × language pairs. The whole-point figures on this page changed for 48 of them — Spanish 9, Arabic 15, Portuguese 23, Bengali 1 — by at most 1.9 points up (Mistral Nemo, Portuguese) and 1.2 down (Phi-4, Portuguese): a model that had answered a set-aside item correctly loses by its removal. Three standings changed, each within a point of a cut-off: **Gemma 3 27B in Spanish** 89.8 → 90.0 (usable → fit), **Qwen 3.5 9B in Portuguese** 90.6 → 89.5 (fit → usable), **Mistral 5 Nano in Arabic** 84.7 → 85.0 on intermediate material (fit for beginners only → fit). None of the Mandarin or Bengali pairs had been drawn for the paper, so nothing moved there. Fifteen more Arabic pairs are the same sentence once the romanisation and the vowel signs are removed (they differ only in how they are read); the paper never used them, and a learner script cannot plant them.

The same re-score carried a correction to the check for English in a reply: a word is now taken whole (an accented word such as "andén" or "inútil" was being cut at its accent — on the published replies this had changed no score), and in Mandarin, Hindi, Arabic and Bengali a name or initialism in Latin letters, or a Latin-script word the pack itself uses, is no longer counted as English. That raised three role-play scores and moved no standing: Mistral Nemo and Ministral 3 3B in Arabic (+0.9 and +0.8 overall), whose every line began with the character's name in Latin letters as a speaker label ("sherif: …", "Tēta Fawzia: …"), and Gemma 3 12B in Bengali (+0.5), where "Deshapriya Park আর Ekdalia Evergreen" no longer makes the line "not Bengali" (its "guidebook-এ" is still English). A name is not English; a speaker label in another script is still a flaw, and it is still counted — as script mixing, in the script section.

**New on this paper (19)** — sat and scored, missed by most of the models rated fit. Setting them aside would lift the average score by 0.6 points and move twelve standings, all upwards. They need a person, because they are of two kinds:

  - *The key looks too narrow* (another answer is as good): "Eu perguntei ela." → key "…para ela." (10 of 14 wrote "…a ela."); "Espero que estuvieras aquí conmigo ahora." → key "Ojalá estuvieras…" (11 wrote "Espero que estés…"); "Lo dije la verdad." (6 wrote "Dije la verdad."); "এটা বই আমার।" → key "এই বইটা আমার।" (9 of 10 wrote "এটা আমার বই।"); "আমি চায়ের চেয়ে কফি বেশি পছন্দ।" (8 wrote "…পছন্দ করি।"); "যতক্ষণ তুমি না আসছ পর্যন্ত, আমি থাকব।"; "আমি নিজের জন্য একটা জামা কিনে দিলাম।" (3 wrote "…কিনলাম।"); "बारिश होकर मैं घर गया।" (8 wrote "बारिश होने पर / के बाद…"); Arabic drill "رَأَيْتُ ____ فِي الشَّارِعِ." (key المُدَرِّسِينَ; 8 wrote المُعَلِّمِينَ); "كان طويل قوي إني نمت". Setting aside these ten alone moves eight standings, the two Gemma 4 31B ones included.
  - *The key looks right and good models still left the error in* — a real, subtle test, worth keeping if a reviewer agrees: "मैं अभी खाना खाता हूँ।" (6 left it); "वहाँ नहीं जाओ।"; "क्या मैं अंदर आता हूँ?"; "أنا بروح الشغل دلوقتي" (8 left it); "电影要开始。" (7 left it); "除了中文以外，我会说法语。" (7); "我感冒了，不会去。"; "Je ne suis pas un étudiant." (11 left it); Arabic drill "عِنْدِي عَشَرَةُ دَنَانِيرَ ____." (key فَقَطْ; 3 wrote Egyptian بسّ).

#### Where small models fail, and how

The first edition's examples stand (they are in the archived analysis): broken grammar in the language being taught, other scripts leaking in, word lists met by writing nonsense, role-plays that lose the thread, correct sentences "corrected". This paper's B1–B2 role-plays add:

- **Other scripts inside non-Latin replies, more than before**, because the pack's tasks name real places and things: Gemma 3 12B in one Bengali role-play wrote "guidebook-এ যা লেখা আছে", "আমার কিছু favourite আছে", "Deshapriya Park আর Ekdalia Evergreen কিন্তু মাস্ট সি!" and then two Hindi words, "आधी রাত" and "जल्दी করে".
- **Repeating instead of rephrasing** when the learner asks for English: Llama 3.3 70B gave "৩ বছরের মধ্যে কী করতে চান?" three times running.
- **The stronger models do what a tutor should**: Gemma 4 31B, asked for English in a Bengali discussion — "আরে, ইংরেজি কেন? আমি আবার সহজ করে বলছি, শুনো।"; and to a one-word answer — "শুধু 'হ্যাঁ' বললে হবে না। তোমার পরিকল্পনাটা খুলে বলো।"

#### Things the harness and tutor teams should know

- **Claude Haiku 5.5 still shows its deliberation to the learner** with the current tutor prompts: in three basic role-plays (Spanish, French, Portuguese) its reply began with English reasoning ("…the learner asked for English. I stay in French and do not translate…") before the line in character. It is scored as English and over length, which pulls Haiku's conduct down to 80–97.
- **A reasoning model can still return nothing**: after the harness's own retry with four times the token allowance, Gemma 4 26B (through OpenRouter, reasoning effort low) was cut off before any text on 16 short questions out of about 700. Reasoning effort "none" removes the problem entirely for this model.
- **GPT-6.2 Sol's capabilities probe is not stable**: one connection reported vision, the next did not.
- **OpenRouter's key endpoint does not show the account's credit.** `GET /api/v1/key` reported a limit of $50 with $40 remaining while `GET /api/v1/credits` showed $10 in all; requests began to fail with HTTP 402 at $9.6. Anything that budgets a run should read `/credits`.
- From the first edition, still true: new OpenRouter accounts are capped at 20 requests a minute on the larger models; Ollama's default context is 4 096 tokens.

#### What was run, and what was not

- **Run on this paper, full exam, all seven languages**: 24 models through OpenRouter — twenty-one with open weights (the twenty of the first ladder, Qwen 3.5 9B and Qwen 3.8 27B with reasoning off as before, and DeepSeek V4.1 Flash) and Claude Haiku 5.5, Gemini 3.5 Flash-Lite and GPT-6 Luna — plus Gemma 4 26B and Gemma 4 31B a second time with reasoning switched off. Harness settings as before: reasoning effort low where the provider reasons, off where noted.
- **Run in part, because the account's credit ran out** (US$10 in all; this ladder had US$5.4 of it rather than the US$7 allowed): Claude Sonnet 5.6 — five languages, no French or Portuguese; GPT-6.2 Sol — six, no Portuguese; Gemini 4 Carbon and Grok 4.7 — Bengali only.
- **Not run**: Claude Opus 5.6 (a full seven-language exam would have cost about US$4–5); Qwen 3.5 9B with reasoning on (on the first ladder it cost fourteen times as much as with reasoning off and timed out). Their earlier scores are under "Not re-tested on this paper".
- **Local 4-bit models** could not be run again — the sandbox has no model server now. Their quick-exam scores from the first paper are carried in the same table, against today's cut-offs: under them Gemma 4 E4B is fit only for Spanish and nothing of 4B or less is usable for Hindi, Arabic or Bengali.
- **Reading check**: kept, with the first ladder's grades; this ladder's texts were not read through, only sampled for the examples above.
