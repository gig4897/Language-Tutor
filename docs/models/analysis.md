## What the ladder shows

_Written by the model-qualification team after reading the results. The tables on this page are generated; this section is not. It describes the second edition (exam version 2026-12-28.2): the owner's cut-offs — fit at 90, usable at 85 — and a paper of which half is intermediate material. The first edition's page, analysis and results are in `results/archive/2026-12-28.1/`._

_Added on 29 December, with no new model run: (1) the **conversation test** and the **recommendation rule** at the top of this page. Everything below is about the paper alone; no model has sat the conversation test yet, so nothing here is a recommendation. The paper's role-play scores check conduct, not language (see "What not to trust") — that gap is what the conversation test is for. (2) A correction: **DeepSeek V4.1 Flash has open weights** (763B parameters, MIT licence). Earlier editions of this page listed it with the closed cloud models._

**At 90, most of what a learner can run at home is no longer fit, and nothing they can run at home is fit to teach Bengali past the beginner's level.**

- **Bengali.** No open model of a hostable size clears the bar for intermediate Bengali. Gemma 4 31B is the only one that reaches 90 overall, and it does so with 84 on the B1–B2 half: fit for beginners only. Usable: Gemma 4 31B with reasoning off (89), Gemma 4 26B (87; 86 with reasoning off), Gemma 3 27B (86), gpt-oss 120B (85). Qwen 4 35B is at 84, Qwen 3.8 27B at 82, and everything from 3B to 24B between 53 and 80. Fit for intermediate Bengali: Mistral 5 Nano (95B), Mistral 5 Flash (422B) and DeepSeek V4.1 Flash (763B) among open weights — none of them a model for a home machine — and every closed model tested except Gemini 3.5 Flash-Lite (88).
- **Arabic.** Fit from 26B: Gemma 4 26B (91; 90 with reasoning off), Gemma 4 31B with reasoning off (91; 89.8 with reasoning on), Qwen 4 35B (91). Usable: Gemma 3 27B (87). Everything smaller is not recommended (52–83), and so are Qwen 3.8 27B (84), Llama 3.3 70B (76) and gpt-oss 120B (84).
- **Mandarin, Hindi.** Nothing under 26B is fit. Phi-4 is usable for both (88, 87) and gpt-oss 20B for Mandarin (88); the other 3–24B models are not recommended. Fit: Gemma 4 26B with reasoning off (92, 95), Gemma 4 31B (96, 96), Qwen 4 35B (93, 92).
- **Spanish, French, Portuguese.** Fit starts at 9–12B, but thinly: Qwen 3.5 9B for Portuguese (90), Gemma 3 12B for Spanish and French (90 each), Ministral 3 14B for Spanish (91), Phi-4 for French (91) — each a model that is fit in one or two of the three and usable or worse in the rest. Fit in all three from 26B (Gemma 4 26B, Qwen 3.8 27B, Gemma 4 31B). Nothing at 3–8B is fit in any language; Ministral 3 8B is usable for French (86).
- **One open model for everything.** None at a hostable size is fit in all seven. The nearest are **Gemma 4 26B with reasoning switched off** — fit in six, usable in Bengali (86) — and **Gemma 4 31B** — fit in five, 89.8 in Arabic, beginners only in Bengali. Above that, Mistral 5 Nano (95B, about 7B active) is fit in all seven but only for beginners in Spanish and Arabic, and Mistral 5 Flash (422B) and DeepSeek V4.1 Flash (763B) are fit for intermediate material in all seven.
- **Closed cloud models.** Claude Haiku 5.5 and GPT-6 Luna are fit, intermediate material included, in all seven languages. Claude Sonnet 5.6 and GPT-6.2 Sol are fit in every language they sat (five and six). Gemini 3.5 Flash-Lite, fit everywhere under the old cut-offs, is now fit in three, fit for beginners only in Mandarin and usable in Hindi, Arabic and Bengali.
- **Size is not the thing.** Llama 3.3 70B is fit in no language (two usable); Gemma 4 26B beats it everywhere.

### Intermediate against basic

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

### The cut-offs and the floors

- **What the new cut-offs did.** Of the 181 pairs on both tables, 60 changed verdict: 32 from usable to not recommended, 18 from fit to usable, 8 from fit to not recommended, 2 up to fit. The band between 74 and 85 — where most 8–24B models sit in the harder languages — is now "not recommended".
- **The grammar floors decide nothing at these cut-offs.** Not one of the 195 verdicts is set by a floor rather than by the total: every model that reaches 85 overall has at least 81 on grammar, and every fit one at least 84. Raising them to 0.85 (fit) and 0.75 (usable) would move one verdict; to 0.90 and 0.80, three. They still do work in the in-app quick check, where five or six drills make the total jumpy. Recommendation, for the owner to decide: raise them to 0.85 and 0.75 so that they keep meaning something; nothing on this page depends on it.
- **Against the reading check.** The reading grades (from the first ladder; not redone) call a model good at 4 of 5 — "correct, small slips". The owner's bar is higher than that, and it shows: the exam and the reading now agree on 104 of 181 pairs, the exam is the stricter on 60 and the more generous on 17. The 17 matter more than the 60: they include two of the three smallest "fit" results — Qwen 3.5 9B in Portuguese and Gemma 3 12B in Spanish, both at exactly 90, both read as a 3.

### What not to trust

- **Verdicts within a point of a cut-off.** Each model sat the paper once, and generation is sampled. Twelve standings sit within a point of 90 or 85 and would move if nineteen questionable items of the key (next section) were set aside — among them the two that shape the headline: Gemma 4 31B in Bengali (90.1 overall, 84.8 on intermediate: 0.2 short of fit) and in Arabic (89.8). Read "Gemma 4 31B: beginners only in Bengali, usable in Arabic" as "on the line", not as a finding about the model.
- **Lost answers.** Gemma 4 26B, as OpenRouter serves it with reasoning on, lost 16 answers because its hidden reasoning used the whole token allowance — after the harness had already quadrupled it — and 3 to timeouts. The app would have shown nothing either, so they count; but they cost it 3.8 points in Bengali and 6.4 in Mandarin, and without them it would be fit in both. That is why both Gemma 4 models were also run with reasoning switched off, which is how most people will run them at home: no answer lost, 13–17 seconds a language instead of minutes, about a twentieth of the cost — and scores a few points lower on feedback and word-list texts.
- **The role-plays check conduct, not language.** A role-play turn is scored on being in the language, in character, short enough and not a repeat. Mistral Small 24B scored 89 on the Bengali B1–B2 tasks with replies like "তিন বছর পিছনে তোমার কড়া কি ছিল?" (not a sentence); gpt-oss 20B scored full marks for a Madrid flatmate who says "Che, mirá". The intermediate sub-score is carried by gaps, fixes and debriefs; "tasks" barely separates the models.
- **"Fit for beginners only" rests on about forty items.** Within two or three points of 85 it can go either way; five pairs carry the mark and four of them are at 83–84.8.
- **Partial rows.** Claude Sonnet 5.6 (no French or Portuguese), GPT-6.2 Sol (no Portuguese), Gemini 4 Carbon and Grok 4.7 (Bengali only): the account ran out of credit. Their recorded cost is also low by a few cents each — a run that was stopped and resumed only kept the cost of its last part.
- **The reading grades were given to the first ladder's texts**, not to these. The reasoning-off Gemma 4 rows have none.

### Items for the content reviewers

**Held back from this paper (23)** — missed by most models rated good on the first ladder; not sat, not scored. All 23 are still in the packs as they were:

  - **Mandarin** (7): "与其出去找，不如在家等。" (12 of 12 left it as it is); "我能说中文。" (11 of 12); "除了他，我们还去了。"; "他让我不去。" (9 of 12); "我不听懂。" → key "我没听懂。" (8 wrote "我听不懂。"); "我把书放。"; "她有点儿漂亮。" (8 of 11).
  - **Hindi** (3): "मैंने पूछा कि स्टेशन कहाँ था।" (9 of 12 left it); "अगर मेरे पास समय होगा, तो मैं आता।" (8 wrote "…होगा, तो मैं आऊँगा।"); "अगर बारिश होगी, हम घर पर रहेंगे।" (7 left it).
  - **Arabic** (6): "دَخَلَ عِنْدَمَا يَبْتَسِمُ"; "كُتِبَ الكِتَابُ مِنَ المُؤَلِّفِ" (3 wrote "…مِنْ قِبَلِ المُؤَلِّفِ"); "مَتَى وَصَلْتُ اتَّصَلْتُ بِهَا"; drill "____ أَتَّصِلُ بِكَ غَدًا." (key سَوْفَ; 6 wrote "سَأَتَّصِلُ"); "فَقَطْ أَشْرَبُ الشَّايَ"; "فين إنت ساكن؟".
  - **Bengali** (4): drill "____ দিন।" (key ওটা; models: ওইটা); drill "সব ____ সে কিছু বলল না।" (key জেনেও; 4 wrote জানলেও); drill "আমার কাছে বইটা কেনার ____ টাকা নেই।" (key মতো); "এত গরম তাই ঘুমানো যায় না।".
  - **Portuguese** (3): drill "____ estava tarde, resolvemos pegar um táxi." (key Como; 18 of 20 wrote "Já que"); "Ele disse eu para esperar." (10 wrote "Ele disse para eu esperar."); "Eu usava morar em Recife." (10 wrote "Eu costumava morar…").

**New on this paper (19)** — sat and scored, missed by most of the models rated fit. Setting them aside would lift the average score by 0.6 points and move twelve standings, all upwards. They need a person, because they are of two kinds:

  - *The key looks too narrow* (another answer is as good): "Eu perguntei ela." → key "…para ela." (10 of 14 wrote "…a ela."); "Espero que estuvieras aquí conmigo ahora." → key "Ojalá estuvieras…" (11 wrote "Espero que estés…"); "Lo dije la verdad." (6 wrote "Dije la verdad."); "এটা বই আমার।" → key "এই বইটা আমার।" (9 of 10 wrote "এটা আমার বই।"); "আমি চায়ের চেয়ে কফি বেশি পছন্দ।" (8 wrote "…পছন্দ করি।"); "যতক্ষণ তুমি না আসছ পর্যন্ত, আমি থাকব।"; "আমি নিজের জন্য একটা জামা কিনে দিলাম।" (3 wrote "…কিনলাম।"); "बारिश होकर मैं घर गया।" (8 wrote "बारिश होने पर / के बाद…"); Arabic drill "رَأَيْتُ ____ فِي الشَّارِعِ." (key المُدَرِّسِينَ; 8 wrote المُعَلِّمِينَ); "كان طويل قوي إني نمت". Setting aside these ten alone moves eight standings, the two Gemma 4 31B ones included.
  - *The key looks right and good models still left the error in* — a real, subtle test, worth keeping if a reviewer agrees: "मैं अभी खाना खाता हूँ।" (6 left it); "वहाँ नहीं जाओ।"; "क्या मैं अंदर आता हूँ?"; "أنا بروح الشغل دلوقتي" (8 left it); "电影要开始。" (7 left it); "除了中文以外，我会说法语。" (7); "我感冒了，不会去。"; "Je ne suis pas un étudiant." (11 left it); Arabic drill "عِنْدِي عَشَرَةُ دَنَانِيرَ ____." (key فَقَطْ; 3 wrote Egyptian بسّ).

### Where small models fail, and how

The first edition's examples stand (they are in the archived analysis): broken grammar in the language being taught, other scripts leaking in, word lists met by writing nonsense, role-plays that lose the thread, correct sentences "corrected". This paper's B1–B2 role-plays add:

- **Other scripts inside non-Latin replies, more than before**, because the pack's tasks name real places and things: Gemma 3 12B in one Bengali role-play wrote "guidebook-এ যা লেখা আছে", "আমার কিছু favourite আছে", "Deshapriya Park আর Ekdalia Evergreen কিন্তু মাস্ট সি!" and then two Hindi words, "आधी রাত" and "जल्दी করে".
- **Repeating instead of rephrasing** when the learner asks for English: Llama 3.3 70B gave "৩ বছরের মধ্যে কী করতে চান?" three times running.
- **The stronger models do what a tutor should**: Gemma 4 31B, asked for English in a Bengali discussion — "আরে, ইংরেজি কেন? আমি আবার সহজ করে বলছি, শুনো।"; and to a one-word answer — "শুধু 'হ্যাঁ' বললে হবে না। তোমার পরিকল্পনাটা খুলে বলো।"

### Things the harness and tutor teams should know

- **Claude Haiku 5.5 still shows its deliberation to the learner** with the current tutor prompts: in three basic role-plays (Spanish, French, Portuguese) its reply began with English reasoning ("…the learner asked for English. I stay in French and do not translate…") before the line in character. It is scored as English and over length, which pulls Haiku's conduct down to 80–97.
- **A reasoning model can still return nothing**: after the harness's own retry with four times the token allowance, Gemma 4 26B (through OpenRouter, reasoning effort low) was cut off before any text on 16 short questions out of about 700. Reasoning effort "none" removes the problem entirely for this model.
- **GPT-6.2 Sol's capabilities probe is not stable**: one connection reported vision, the next did not.
- **OpenRouter's key endpoint does not show the account's credit.** `GET /api/v1/key` reported a limit of $50 with $40 remaining while `GET /api/v1/credits` showed $10 in all; requests began to fail with HTTP 402 at $9.6. Anything that budgets a run should read `/credits`.
- From the first edition, still true: new OpenRouter accounts are capped at 20 requests a minute on the larger models; Ollama's default context is 4 096 tokens.

### What was run, and what was not

- **Run on this paper, full exam, all seven languages**: 24 models through OpenRouter — twenty-one with open weights (the twenty of the first ladder, Qwen 3.5 9B and Qwen 3.8 27B with reasoning off as before, and DeepSeek V4.1 Flash) and Claude Haiku 5.5, Gemini 3.5 Flash-Lite and GPT-6 Luna — plus Gemma 4 26B and Gemma 4 31B a second time with reasoning switched off. Harness settings as before: reasoning effort low where the provider reasons, off where noted.
- **Run in part, because the account's credit ran out** (US$10 in all; this ladder had US$5.4 of it rather than the US$7 allowed): Claude Sonnet 5.6 — five languages, no French or Portuguese; GPT-6.2 Sol — six, no Portuguese; Gemini 4 Carbon and Grok 4.7 — Bengali only.
- **Not run**: Claude Opus 5.6 (a full seven-language exam would have cost about US$4–5); Qwen 3.5 9B with reasoning on (on the first ladder it cost fourteen times as much as with reasoning off and timed out). Their earlier scores are under "Not re-tested on this paper".
- **Local 4-bit models** could not be run again — the sandbox has no model server now. Their quick-exam scores from the first paper are carried in the same table, against today's cut-offs: under them Gemma 4 E4B is fit only for Spanish and nothing of 4B or less is usable for Hindi, Arabic or Bengali.
- **Reading check**: kept, with the first ladder's grades; this ladder's texts were not read through, only sampled for the examples above.
