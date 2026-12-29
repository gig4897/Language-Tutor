# Test plan

How the owner and Claude test Continuo together: **Claude guides, the owner tests, the owner
reports, Claude fixes.** One stage at a time. Results are kept in [`TEST-LOG.md`](TEST-LOG.md)
so a later session can pick up where the last one stopped.

Everything here has only been tested by machine: unit tests, a headless browser, and live
models through an API. No person has used it, nothing has run on a real phone, and the Docker
image has never been built. These stages cover exactly those gaps.

## How it works

1. Do one stage. Each lists what you need, the steps, what you should see, and what to report.
2. Copy the report block below, fill it in, and send it to Claude — in the session you already
   have, or a new one opened on this repository (start with "Test plan, stage 3 report").
3. Claude reproduces what it can in its sandbox, fixes it, pushes, and tells you what to pull.
   What it cannot reproduce (your phone's microphone, your GPU) it asks you about.
4. Claude records the outcome in `TEST-LOG.md` and names the next stage.

A stage is done when you say it passed, or when the problems left are ones you have chosen to
live with.

### Report block

```
Stage:
Where: (Linux box / laptop browser / phone — which browser)
Result: passed / passed with problems / blocked
Problems:
1. [blocks me | wrong | confusing | slow | idea] where it was — what I did — what I expected — what happened
2. …
Asked-for details: (timings, numbers, command output the stage asks for)
```

Add screenshots where a screen looks wrong. For anything about the server, add the output of
`docker compose logs app --tail 80`. **Never paste a password or an API key.** If a log shows
one, cut that line.

### Updating after a fix

```sh
cd Language-Tutor
git pull
docker compose up -d --build
```

On each device, close and reopen the app once; it offers the new version when it has it.

---

## Stage 0 — Tell Claude about your setup (5 minutes)

So the next stages can be exact. Answer in one message:

1. The Linux box: which distribution and version, and is Docker already installed
   (`docker --version`, `docker compose version`)?
2. Its GPU and memory, and which model server you run (Ollama, LM Studio, llama.cpp, vLLM, …)
   with which model.
3. Do you already use Tailscale on the box and the phone?
4. Phone: iPhone or Android, and which browser you normally use.
5. Which language you will study first, and roughly how much you already know.
6. Is GitHub sign-in set up on the box (`gh auth status`, or an SSH key)? The repository is
   private, so cloning needs it.

## Stage 1 — Install on the Linux box (20–30 minutes)

**What has been checked already:** the steps the Docker build performs (install, build the app,
bundle the server) and the bundled server starting against an empty database, creating the first
account, refusing a second, and syncing — all run by hand outside Docker. **Not checked:** Docker
itself. Expect that this stage may need a fix.

Steps, following [`SELF-HOSTING.md`](SELF-HOSTING.md) section 2:

```sh
git clone https://github.com/gig4897/Language-Tutor.git
cd Language-Tutor
time docker compose up -d
docker compose ps
docker compose logs app --tail 30
```

Then open <http://localhost:8080> on the box (or through an SSH tunnel:
`ssh -L 8080:localhost:8080 yourbox`).

You should see:

- `docker compose ps`: `app` and `db` both **healthy** within about a minute of the build ending.
- The log says `listening on`, `sign-up: the first account only`, `model server: none`.
- The app opens on a welcome screen.
- Settings → **Sign in or create an account** creates your account. A second account from
  another browser is refused with "This server is not taking new accounts".

Report: how long the build took, the `ps` output, whether the account was created. If the build
failed, the last 40 lines of its output.

## Stage 2 — Connect your model (15 minutes)

1. Point the server at your model server: put `MODEL_UPSTREAM=…` in `.env` (SELF-HOSTING
   section 5 has the line for Ollama, LM Studio and others), then `docker compose up -d`.
   `docker compose logs app` should say `model server: connected`.
2. In the app, connect a model and choose **This server's model**; pick the model.
3. Let the model check for your language run to the end.
4. Optional: connect a cloud model too (OpenRouter sign-in is one tap) to compare.
5. Optional: connect your own Cloudflare Workers AI account: **Paste a key → Cloudflare Workers
   AI**, then the account ID and token. Nothing to set on the server.

You should see: a connection test that takes seconds, then a check that ends in one of three
plain verdicts with a score. Fit is 90 or more; usable is 85 to 89.

Report: the model and its size, the verdict and score, how long the check took, and whether the
verdict matches the row for that model in [`models/README.md`](models/README.md), if it has one.

## Stage 3 — Phone over Tailscale (20 minutes)

SELF-HOSTING sections 3 and 4: `tailscale serve --bg 8080`, add the `https://…ts.net` address
to `APP_ORIGIN`, `docker compose up -d`, open the address on the phone, sign in, add to the
home screen.

Check:

- [ ] The address opens on the phone, on Wi-Fi and on mobile data.
- [ ] Sign-in works on the `https` address.
- [ ] The app installs to the home screen and opens full screen from its icon.
- [ ] The model is offered as **This server's model** on the phone with nothing to type.
- [ ] Sync: finish one activity on the laptop; within a minute it shows in Progress on the
      phone. Then the other way round.
- [ ] Offline: switch on flight mode, open the app from its icon, do one review. Switch flight
      mode off; the activity reaches the laptop.

Report: which of the six passed, and what you saw for any that did not.

## Stage 4 — First real session (25 minutes, laptop)

Start the language you named in stage 0. On "Where are you starting?" choose **I know some** if
you do, and note where it places you.

Do whatever the stream gives you for 25 minutes. For each kind of activity you meet:

| Activity | Look for |
| --- | --- |
| Story | Can you read it at your level? Tap a word: is the meaning right? Do the questions test the story? |
| Conversation | The tutor stays in character and never stops to correct you. **Hint** gives a start, then the phrase. Make two mistakes on purpose. |
| Feedback after the conversation | At most three of your errors, each a real error, each correction right. |
| Review | It asks you to recall, not to recognise. Wrong answers come back later. |
| Sounds | The clips play, and the two words of a pair sound different. |
| Culture note | The photo is from the right country; the source line is there. |
| Retell | The three timed rounds make sense. |

Report:

- Where it placed you, and whether that felt right.
- Every sentence in the language that was **wrong or odd** — copy it. You are the first person
  to read this content who was not an AI.
- How long the tutor took to start replying (under 3 seconds / up to 10 / longer).
- Anything you had to guess how to use.
- Your fluency score before and after.

## Stage 5 — Speaking and listening (20 minutes, phone)

1. In a conversation, answer by voice. Does it hear you correctly? Is what it heard shown?
2. Listen to the tutor's voice. Which voice is it — the phone's own, or a provider's?
3. Sounds activities: listen to at least ten pairs.
4. Set phrases: play at least ten, including some intermediate ones. Many intermediate phrases
   are sentence starters that end in "…". The recording voice sometimes invents a word after the
   dots; the check that was run catches that only weakly, so listen for a word that is not
   written.
5. Settings → turn on **Type instead of speaking**, then **Read instead of listening**: nothing
   should ask for the microphone or require sound afterwards.

Nobody has listened to the pre-recorded audio; it was checked only by a speech recogniser.
Report every clip that is mispronounced, clipped, in the wrong language or accent, or too
quiet — with the text it was meant to say.

## Stage 6 — Camera and dictionary (15 minutes, phone)

- **Lens → Read:** point at printed text in the language — a label, a menu, a book page. Are the
  words read correctly? Keep some.
- **Lens → Name it:** point at three objects. Right word, right meaning?
- **Dictionary:** look up a word in the language and one in English; **Add to my words**.
- Carry on in Learn for ten minutes: do the kept and added words turn up?

Report: wrong readings, wrong names, and whether the words came back.

## Stage 7 — Fluency over a week (2 minutes of notes a day)

The rule the score must follow: **it moves only when you are scored while learning. Time on the
app never raises it, and time away never lowers it.** A setback shows only when you come back
and your answers are worse.

| Day | Do | The score should |
| --- | --- | --- |
| 1–3 | Study at least 15 minutes | Move with how well you answered |
| 3 | Leave an activity open, untouched, for 10 minutes | Not move |
| 4–6 | Do not open the app | — |
| 7, before anything | Open Progress | Be exactly what it was at the end of day 3; days 4–6 shown as not measured |
| 7 | Study normally | Drop if you had forgotten things, hold if you had not |
| 8 | Study, answering carefully | Recover what day 7 took, as you get things right again |

Two details that explain what you will see. Recalling a word counts only when it comes at
least eight hours after you last met it, and only the first time you pass it, so repeating
cards in one sitting does not move the score. And after a week or more away the app gives you
overdue reviews first, so that anything you forgot is measured early. (Progress → **How is
this worked out?** says the same in the app.)

Report each day: minutes studied, score at the start and end, and one line — did the movement
match how you actually did?

Stages 8 to 10 can run during this week.

## Stage 8 — Intermediate material, with a second account (25 minutes)

The intermediate conversations need a learner who is placed at about B1, and the server's model
only answers signed-in people. So this stage uses a second account, which also tests adding a
person to the household.

1. Open sign-up, create a test account, close sign-up again (SELF-HOSTING section 6). Check
   that a third account is refused afterwards.
2. In a private browser window, sign in as the test account and start the same language. On
   "Where are you starting?" choose **I know some** and answer that you know every word, so it
   places you as high as it will. Note the level it gives.
3. Play a conversation about a personal topic and one that is a discussion. Does the tutor ask
   follow-up questions in the first, and hold a view in the second?
4. Finish a conversation, then keep going until the same situation returns. It should come back
   with a twist ("This time: …"), not as a repeat.
5. Were the goal and the steps ticked off correctly? This checker is known to be unreliable.
6. Your own account's progress must be untouched by any of this.

Report: where it placed the test account, wrong ticks, tutor lines that were wrong or
unnatural, twists that made no sense, and whether the two accounts stayed separate.

## Stage 9 — Your data (20 minutes)

- Settings → **Export**; then erase the device; then **Import** the file. Score and history
  must be identical.
- Back up and restore the server database (SELF-HOSTING section 7).
- Update: `git pull && docker compose up -d --build`. Accounts and progress survive.

Report: anything that differed after a round trip.

## Stage 10 — Another script (10 minutes, optional)

Start Arabic, Mandarin, Hindi or Bengali as a new learner on the phone. Do the letters render
correctly, does the romanisation appear, does the audio play? Screenshots of anything that looks
broken.
