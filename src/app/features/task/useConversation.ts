/**
 * Runs the live conversation: sends each learner turn to the tutor, streams the reply in, and
 * keeps the transcript safe when something goes wrong.
 *
 * The learner's turn comes back as soon as the reply is on screen in full. The tutor may go on
 * working for several seconds after that (which goal steps did the turn settle?); a message
 * sent in the meantime is held and goes out the moment that work is done.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { LearnerContext, LearnerState, TaskContent, TaskTurnResult, Tutor } from '@/contracts';
import { conversationReducer, historyBefore, openLine, startConversation } from './conversation';
import type { ConversationAction, ConversationState, EndReason, LearnerLine } from './conversation';
import type { ComposerMessage } from './shared/Composer';
import { describeFailure, isAbort } from './shared/failure';

/** The tutor's `taskTurn` input, plus the "line is complete" signal the tutor brain offers beyond the contract. */
type TurnInput = Parameters<Tutor['taskTurn']>[0] & { onReplyEnd?: () => void };

export interface ConversationController {
  state: ConversationState;
  /** True while the learner cannot send: a reply is being fetched or streamed, or a message is already held. */
  replying: boolean;
  /** The reply is on screen in full; the tutor is only working out where that leaves the conversation. */
  settling: boolean;
  /** A message sent while the tutor was still settling the turn before; it goes out as soon as that is done. */
  queued: ComposerMessage | null;
  /** A message handed back to the composer (after a cancel or "Edit"). */
  restored: (ComposerMessage & { nonce: number }) | null;
  send(message: ComposerMessage, hinted: boolean): void;
  /** Ask again for the reply that did not arrive — the learner's words are already in the transcript. */
  retry(): void;
  /** Stop waiting for the reply and take the message back for editing. */
  cancel(): void;
  /** After a failure: take the message back for editing. */
  edit(): void;
  end(by: EndReason): void;
}

export interface ConversationDeps {
  tutor: Tutor;
  content: TaskContent;
  learner: LearnerState;
  context: LearnerContext;
  /** A reply arrived whole (speak it, count the time). */
  onReply?: (result: TaskTurnResult, lineId: number) => void;
}

export function useConversation({ tutor, content, learner, context, onReply }: ConversationDeps): ConversationController {
  const [state, dispatchRaw] = useReducer(conversationReducer, content, startConversation);
  // The async turn needs the state as it is *now*, not as it was when the turn started.
  const current = useRef(state);
  const dispatch = useCallback((action: ConversationAction) => {
    current.current = conversationReducer(current.current, action);
    dispatchRaw(action);
  }, []);

  const [restored, setRestored] = useState<(ComposerMessage & { nonce: number }) | null>(null);
  /** The learner line whose reply is complete on screen (its result may still be on its way). */
  const [shownFor, setShownFor] = useState<number | null>(null);
  const [queued, setQueuedState] = useState<{ message: ComposerMessage; hinted: boolean } | null>(null);
  const queue = useRef<{ message: ComposerMessage; hinted: boolean } | null>(null);
  const setQueued = useCallback((value: { message: ComposerMessage; hinted: boolean } | null) => {
    queue.current = value;
    setQueuedState(value);
  }, []);
  const shownRef = useRef<number | null>(null);
  shownRef.current = shownFor;
  const nonce = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const latest = useRef({ tutor, content, learner, context, onReply });
  latest.current = { tutor, content, learner, context, onReply };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
    };
  }, []);

  const handBack = useCallback((line: Pick<LearnerLine, 'text' | 'via' | 'speech'>) => {
    nonce.current += 1;
    setRestored({ text: line.text, via: line.via, ...(line.speech ? { speech: line.speech } : {}), nonce: nonce.current });
  }, []);

  /** Start a turn for a message, if the conversation can take one. Returns the line to run. */
  const begin = useCallback(
    (message: ComposerMessage, hinted: boolean): LearnerLine | null => {
      const before = current.current;
      dispatch({ type: 'send', text: message.text, via: message.via, ...(message.speech ? { speech: message.speech } : {}), hinted });
      const line = openLine(current.current);
      return current.current === before || !line || line.status !== 'waiting' ? null : line;
    },
    [dispatch],
  );

  const run = useCallback(
    async (line: LearnerLine) => {
      const controller = new AbortController();
      abort.current = controller;
      const deps = latest.current;
      const mine = () => alive.current && !controller.signal.aborted && current.current.pendingId === line.id;
      let next: LearnerLine | null = null;
      try {
        const input: TurnInput = {
          task: deps.content,
          history: historyBefore(current.current, line.id),
          learnerSaid: line.text,
          state: deps.learner,
          context: deps.context,
          signal: controller.signal,
          onDelta: (text) => {
            if (mine()) dispatch({ type: 'delta', text });
          },
          // The line is complete: the learner may answer it while the tutor finishes its bookkeeping.
          onReplyEnd: () => {
            if (!mine()) return;
            shownRef.current = line.id;
            setShownFor(line.id);
          },
        };
        const result = await deps.tutor.taskTurn(input);
        if (!alive.current || controller.signal.aborted || current.current.pendingId !== line.id) return;
        dispatch({ type: 'reply', result, maxTurns: deps.content.maxTurns });
        setShownFor(null);
        const reply = current.current.lines[current.current.lines.length - 1];
        if (reply) latest.current.onReply?.(result, reply.id);
        // A message the learner sent meanwhile goes out now — unless that reply ended the conversation.
        const held = queue.current;
        if (held) {
          setQueued(null);
          if (current.current.ended === null) next = begin(held.message, held.hinted);
        }
      } catch (error) {
        if (!alive.current || current.current.pendingId !== line.id) return;
        setShownFor(null);
        // Whatever was held goes back to the composer: the turn it answered did not finish.
        const held = queue.current;
        if (held) setQueued(null);
        if (controller.signal.aborted || isAbort(error)) {
          // Stopped without our asking (the tutor gave up on its own): the words go back to the composer.
          dispatch({ type: 'withdraw' });
          handBack(held ? held.message : line);
          return;
        }
        dispatch({ type: 'fail', failure: describeFailure(error, { title: 'The reply did not arrive', message: 'Your message is safe. Try again in a moment.' }) });
        if (held) handBack(held.message);
      } finally {
        if (abort.current === controller) abort.current = null;
      }
      if (next) await run(next);
    },
    [begin, dispatch, handBack, setQueued],
  );

  const send = useCallback(
    (message: ComposerMessage, hinted: boolean) => {
      const now = current.current;
      if (now.pendingId !== null) {
        // The reply to the last turn is on screen but not settled yet: hold this one (one at most).
        if (!now.ended && shownRef.current === now.pendingId && !queue.current && message.text.trim()) setQueued({ message, hinted });
        return;
      }
      const line = begin(message, hinted);
      if (line) void run(line);
    },
    [begin, run, setQueued],
  );

  const retry = useCallback(() => {
    const before = current.current;
    dispatch({ type: 'retry' });
    const line = openLine(current.current);
    if (current.current === before || !line) return;
    void run(line);
  }, [dispatch, run]);

  const cancel = useCallback(() => {
    // A held message is simply taken back; the turn before it carries on settling.
    const held = queue.current;
    if (held) {
      setQueued(null);
      handBack(held.message);
      return;
    }
    const line = openLine(current.current);
    if (!line || current.current.pendingId !== line.id) return;
    // Withdraw first: a tutor that ignores the abort signal must not leave the turn hanging.
    dispatch({ type: 'withdraw' });
    setShownFor(null);
    handBack(line);
    abort.current?.abort();
  }, [dispatch, handBack, setQueued]);

  const edit = useCallback(() => {
    const line = openLine(current.current);
    if (!line || current.current.pendingId !== null) return;
    dispatch({ type: 'withdraw' });
    handBack(line);
  }, [dispatch, handBack]);

  const end = useCallback(
    (by: EndReason) => {
      // Ending with a reply still on its way: stop waiting, but keep what the learner said.
      const controller = abort.current;
      dispatch({ type: 'end', by });
      setQueued(null);
      setShownFor(null);
      controller?.abort();
    },
    [dispatch, setQueued],
  );

  const settling = state.pendingId !== null && shownFor === state.pendingId;
  return { state, replying: state.pendingId !== null && (!settling || queued !== null), settling, queued: queued?.message ?? null, restored, send, retry, cancel, edit, end };
}
