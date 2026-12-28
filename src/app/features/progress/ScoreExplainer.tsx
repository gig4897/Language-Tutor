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
            Only what you show you can do, unaided, the first time: understanding something new, getting through a conversation task, the short check-in that comes round every five hours or so of study. What you say and write in tasks is
            graded against descriptions of each level.
          </p>
          <p>It moves both ways. Evidence that something is harder for you than the estimate assumed lowers it.</p>
        </Part>
        <Part title="What does not">
          <p>
            Time spent, days in a row, or how many activities you finish. Scheduled reviews do not move it either: they are timed so that you get about nine in ten right, so getting them right says little about your level.
          </p>
        </Part>
        <Part title="Time away">
          <p>
            Language slips when it is not used, so the estimate declines during a break, in line with how quickly you tend to forget. It recovers as you return — relearning is faster than learning — and the history keeps every day,
            including the dips.
          </p>
        </Part>
        <Part title="The range">
          <p>
            The “likely” range is how sure the estimate is. It is wide at the start and after a break, and narrows as evidence comes in. A skill you have not practised lately is estimated partly from its neighbour (listening from reading,
            speaking from writing) and marked as such.
          </p>
        </Part>
        <Part title="What it is not">
          <p>An exam result or a certificate. The levels are a guide. It is computed on your device from your own history, the same way whichever model you connect.</p>
        </Part>
      </div>
    </Sheet>
  );
}
