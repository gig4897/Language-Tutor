/**
 * Prints the model-board fixtures as JSON, for the specs that serve them in place of the
 * published `/models/board.json`:
 *
 *   pnpm exec tsx e2e/lib/board-fixture.ts
 *
 *   full     every state the page draws: solid and dashed boxes, a boxed row, beginners only,
 *            usable, not recommended, an older result, a language not sat
 *   pending  the same board before any model has sat the conversation test (today's state):
 *            nothing solid, `conversationPending` set
 *
 * They are the unit tests' own fixtures (src/app/features/models/fixtures.ts), so the page is
 * held to the same data in both.
 */
import { zModelBoard } from '../../src/contracts';
import { pendingBoard, SAMPLE_BOARD } from '../../src/app/features/models/fixtures';

const full = zModelBoard.parse(SAMPLE_BOARD);
const pending = zModelBoard.parse(pendingBoard());
console.log(JSON.stringify({ full, pending }));
