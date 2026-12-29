/** "How is this score worked out?" — the short, plain version. */
import type { ReactNode } from 'react';
import { Sheet } from '@/ui';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-sans text-base font-semibold text-ink">{title}</h3>
      <div className="mt-1 flex flex-col gap-2 text-sm text-muted">{children}</div>
    </section>
  );
}

export function ScoreExplainer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} size="lg" title="How the score is worked out" description="An estimate of what you can do in the language right now — not a count of what you have done in the app.">
      <div className="flex flex-col gap-5">
        <Part title="The scale">
          <p>
            It runs from 0 to 600, with 100 for each level of the European framework: 100 is A1, 200 is A2, 300 is B1, and so on up to C2. Your level is the band the score falls in.
          </p>
          <p>
            Listening, speaking, reading and writing are each estimated on their own. The headline counts listening and speaking for 30% each and reading and writing for 20% each, because being able to talk with people is the point.
          </p>
        </Part>
        <Part title="What moves it">
          <p>
            Being scored while you learn, and nothing else: understanding something new the first time, recalling a word unaided a day or more after you last met it, getting through a conversation, and what you say and write, graded
            against descriptions of each level. There are no set exams.
          </p>
          <p>It moves both ways. Answers that are better than the estimate expected raise it; answers that are worse lower it, the same day.</p>
        </Part>
        <Part title="What does not">
          <p>
            Time. Not time spent, days in a row or how many activities you finish — and not time away: the score never falls because the calendar moved on.
          </p>
          <p>Repeating cards you already know does not raise it either. Each word counts once, when you first recall it after a real gap, and practising it again within the same sitting counts for nothing.</p>
        </Part>
        <Part title="Coming back after a while">
          <p>
            While you are not studying, nothing is measured, so the score stays exactly where your answers left it. The history draws that stretch flat and dotted.
          </p>
          <p>
            If some of it has gone, your answers will say so, and the score falls then — by what you actually show, not by a guess. A word you used to recall and now cannot counts against it until you recall it again.
          </p>
        </Part>
        <Part title="The range">
          <p>
            The “likely” range is how sure the estimate is. It is wide at the start, widens when you have not been measured lately, and narrows as answers come in. A skill with little evidence of its own is estimated partly from its
            neighbour (listening from reading, speaking from writing) and marked as such.
          </p>
        </Part>
        <Part title="What it is not">
          <p>An exam result or a certificate. The levels are a guide. It is computed on your device from your own history, the same way whichever model you connect.</p>
        </Part>
      </div>
    </Sheet>
  );
}
