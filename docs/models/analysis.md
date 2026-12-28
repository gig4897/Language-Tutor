## What the ladder shows

_Written by the model-qualification team after reading the results and the kept texts. The tables on this page are generated; this section is not._

**The floor depends on the language far more than on the model family.**

- **Spanish, French, Portuguese** — usable from 3–4B (marginal: the model writes correct sentences but slips on grammar drills and on feedback), fit from 8–9B (Ministral 3 8B for Spanish; Qwen 3.5 9B with reasoning off for all three), and reliably fit from 12–14B (Gemma 3 12B, Phi-4).
- **Mandarin, Hindi** — nothing under 8B is fit. 8–24B models are marginal: they hold a conversation and stay in script, but drop to 55–80 % on grammar drills and miss or invent errors in feedback. Fit from about 26B (Gemma 4 26B, Gemma 3 27B for Hindi; gpt-oss 20B scrapes through for Mandarin on closed questions but its own texts read badly — see below).
- **Arabic, Bengali** — **nothing under 12B is fit, and of the 12–24B models only Gemma 3 12B reaches marginal.** Every Mistral, Qwen, Llama, Phi and gpt-oss model up to 24B was rated poor for both, and so was Llama 3.3 70B for Bengali. Fit starts at Gemma 4 26B (Arabic) and Gemma 4 31B (Bengali). If a learner wants Bengali or Arabic on their own hardware, the honest answer today is a 24 GB GPU and a Gemma-family model, or a cloud model.
- **Every cloud model tested, including the cheapest tier, is fit for all seven languages** (Claude Haiku 5.5, GPT-6 Luna, Gemini 3.5 Flash-Lite, Mistral 5 Flash, DeepSeek V4.1 Flash; flagships on the quick exam). A full seven-language exam on a small cloud model costs one to twenty cents.
- **~1B models are not tutors.** Gemma 3 1B in Spanish: a third of the grammar drills, a one-line "story", an English preamble ("Okay, here are four sentences…"), the same reply three turns running and an invented price.

### Where small models fail, and how

These are from the kept texts (`results/*.json`), not from the scores.

- **They break the grammar they are supposed to teach.** Gemma 3 4B, Bengali: "আমরা আদালত থেকে আসা" (a verbal noun where a finite verb is needed). Llama 3.1 8B, Bengali: a whole story of them — "রাহুল আসা হল / কাজ করা হওয়া". Ministral 3 3B, Hindi: "प्रिया कहता है" (masculine verb for a woman). Gemma 3 12B, Arabic: "نَرَى رَجُلٌ" (nominative for an object). Gemma 3 12B, Spanish: "Nosotros sentimos mucho bien".
- **They leak other scripts and languages.** Gemma 3 4B, Bengali: "সব sorts-এর ফল", "সেventy টাকা". Gemma 3 12B, Bengali: the Vietnamese word "chợ" at the head of a Bengali sentence. Mistral Nemo, Bengali: Cyrillic and Chinese inside words ("выкарыচারপত্র", "政治家দের"). Ministral 3 14B, Bengali: Japanese "そこで". Mistral Small 24B, Arabic: "لا يوجد_many إزعاج", "ساعتها beautiful".
- **They cannot stay inside a word list without wrecking the text.** Asked to repair a story, Gemma 3 4B (local) turned "La clase es para aprender más" into "La clase es para ver lo más" — inside the list, and nonsense. gpt-oss 20B writes telegraphic lists to stay safe: "Ana e Pedro estão casa. / Eu e Pedro têm mãe."
- **They lose the thread of a role-play.** The seller repeats the customer's question (Llama 3.1 8B, Mandarin: "有更便宜的吗？"), changes the price (Gemma 3 4B: 60 → 45 → 50), copies the learner's own error back (Ministral 3 8B, Mandarin: "六十一个斤"), or hands over exactly the word the learner was supposed to find (Gemma 3 12B, Arabic: "نافذة؟ شباك.").
- **They "correct" correct sentences.** In feedback after a conversation the 8B models found the planted errors and then also rewrote good lines ("¿Qué estás haciendo?" → "qué haces"; "Hablo un poquito de español" → "un poco"). Debrief scores of 35–55 % at 3–14B against 80–100 % for cloud models are mostly this.
- **Reasoning switched on makes small models slower, dearer and sometimes worse.** Qwen 3.5 9B as OpenRouter serves it spent 0.3–1.0 million reasoning tokens per language, timed out on every Arabic role-play turn and cost fourteen times as much as the same model with reasoning off, for no better scores. On Ollama, Gemma 4 and Qwen 3.5 think by default: a one-sentence answer took 31 s with thinking and 1.5 s without.

### How the thresholds were chosen

The first proposal (equal-ish weights, good ≥ 80) was checked against a reading of each model's own texts: three kinds of text per model and language (a constrained story, free writing, a role-play), graded 1–5 for naturalness and correctness, 4–5 read as good, 3 as marginal, 1–2 as poor. On the first 84 model × language pairs the first proposal agreed with the reading 55 times and was more generous than the reading 27 times — it called "good" models whose texts had real errors.

Three things were then changed, in this order:

1. **Scoring that the reading showed to be too easy was tightened** (and stored replies re-scored, so no model was re-run for it): a one-line "story" no longer passes the word-list test; a role-play turn that repeats the previous one scores nothing; a price or time that is not among the character's facts counts against the turn; script purity is measured over every generated text rather than on one writing sample.
2. **Weights were moved to where the models actually differ.** Vocabulary multiple-choice (97–100 % for every model from 3B up) and structured output (99–100 %) cannot separate anything and went down to 5 % each. Grammar drills, which fell from ~95 % (cloud) through ~80 % (12–27B) to 35–60 % (3–8B, hard languages), went up to 30 %; debrief up to 15 %.
3. **Cut-offs were set at the natural breaks.** A grid over cut-offs and gates was scored against the reading. Agreement peaks on a plateau around good ≥ 86 and marginal ≥ 74 with a grammar gate of 65 for marginal; moving either cut-off two points either way loses three to five pairs. The same optimum came out with 84 and with 147 graded pairs.

With the rules in force the exam and the reading agree on about four in five pairs (the exact count is in "Reading check" below). Nearly all the rest differ by one step, at a boundary, and more often with the exam the stricter of the two. The breaks are visible in the overall scores: cloud models 86–100; open models of 26B and up 81–96; open 8–24B models 55–96 depending almost entirely on the language; 3–4B models 56–83.

Gates: structure ≥ 0.9, script purity ≥ 0.85, grammar ≥ 0.8 and conduct ≥ 0.6 for good; structure ≥ 0.7, purity ≥ 0.6, grammar ≥ 0.65 for marginal. In practice only the grammar gate bit on this ladder: no model from 3B up failed structured output through the harness's ladder, and wrong-script output showed up as an occasional stray word, not as a habit. The conduct gate is set so that one bad turn out of three (the quick check has only three) does not on its own deny "good".

### What the exam cannot see, and what to do about it

- **It does not grade the grammar of free text.** A model can be good at closed questions and still write badly under the word limit. gpt-oss 20B is the clear case: 97 % on Portuguese drills, rated good, and its constrained stories are broken ("Eu e Pedro têm mãe"); the reading gave it 2. The two outright disagreements (read poor, rated good) are both this model. The proposed fix for the next exam version is a production section — translate pack sentences into the language and score against the pack with a character n-gram measure — which needs every model re-run and was not done here.
- **The quick check is 22 items.** One grammar drill is 17–20 points of the grammar section. Local Gemma 3 4B was rated good for Spanish on the quick check and marginal on the full exam (same weights, served by OpenRouter). Treat a quick-check "good" as "not obviously unfit"; the connect screen should say so.
- **The answer key has a ceiling below 100.** Some drills admit a second answer and some pack "errors" are acceptable in context, even after the content cross-checks; flagship models sit at 80–100 on correction and debrief for that reason, not because they are wrong.
- **A few "correct" pack sentences are fragments** ("el libro y la mesa"), which a careful model may reasonably flag. Excluding them changes the paper, so it is left for the next version.
- **Role-play scenes, marker words and tutor filler lines were written by this team**, not by the content teams, and have not been through the content review.

### Things the harness and tutor teams should know

- **Reasoning text reaches the learner.** Claude Haiku 5.5 through OpenRouter sometimes puts its deliberation in the reply ("The learner asked in English for a translation, which is out of character. I should stay in character…") — in English, in the middle of a Mandarin role-play. The tutor's `visibleReply` passes it through.
- **Ministral models end role-play lines with "---"** (their version of the `###` state mark), and Ministral 3 3B leaks "--- YOU:"; `visibleReply` shows both.
- **Thinking models need `reasoning_effort` on structured calls too, and on Ollama.** The adapter sends it only on chat calls and not at all for the Ollama preset. Hosted reasoning models then think at default effort on every structured call (Gemini 4 Carbon: 12 cents for one 25-call quick check), and local Gemma 4 / Qwen 3.5 burn the whole token cap on thinking and return nothing.
- **New OpenRouter accounts are capped at 20 requests a minute on the bigger models** (Claude Sonnet, GPT-6.2 Sol, GPT-6 Luna, Gemini 4 Carbon). The harness retries a 429 twice within a couple of seconds and then reports `quota`; a quick check run four at a time fails at once. Run it one at a time with pacing, or wait as long as the provider says.
- **Claude Sonnet 5.6 through OpenRouter took 2.2 requests per structured call**: the first rung fails every time and is not remembered.
- **Ollama's default context is 4 096 tokens.** The exam's longest prompt fits; a long conversation with a 300-word allowed list will not, and Ollama truncates silently.
- **Lexicon oddities met on the way**: Mandarin 月 glossed "moon" (models then write "看月"), Portuguese "controlo" (European spelling) in a Brazilian pack, "在家" counted as one unknown word although both characters are known, and noisy first glosses (confiar = "to reassure").

### What was run reduced, or not at all

- **Local models**: quick exam only, without the vision item, and only for the models and languages shown. The shared Ollama server reached the sandbox's time limit and stopped mid-ladder; a private one was started for the rest. The machine was shared and CPU-only (often a few words per second), so items that ran out of time were left out of the scores rather than counted as failures, and local speed figures say nothing about a learner's own machine. Gemma 3 1B in Bengali was cut short at 20 of 21 items and is not reported.
- **Flagship cloud models** (Claude Sonnet 5.6 and Opus 5.6, GPT-6.2 Sol, Gemini 4 Carbon, Grok 4.7): quick exam only, and for three of them only two to four languages, because they cost 5–13 cents per language per quick check.
- **Cut by the per-model spending limit**: Gemma 4 26B (no French or Portuguese), Qwen 3.5 9B with reasoning on (four languages), DeepSeek V4.1 Flash (no Portuguese).
- **Not run**: Qwen 3.5 122B, Llama 4 Maverick, Gemini 3.8 Flash and the 12B local models, dropped to stay inside the US$5 cap.
- **Added after the ladder, at the owner's request**: Mistral 5 Nano and Qwen 3.8 27B (reasoning off), full exam, all seven languages. They sat the same paper but with the later harness and tutor prompts (reasoning effort is now sent on structured calls; replies are cleaned of leaked reasoning), so they are not strictly like-for-like with the rows above, and their texts have not been through the reading check.
