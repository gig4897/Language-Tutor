/**
 * Runs the live conversation: sends each learner turn to the tutor, streams the reply in, and
 * keeps the transcript safe when something goes wrong.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { LearnerContext, LearnerState, TaskContent, TaskTurnResult, Tutor } from '@/contracts';
import { conversationReducer, historyBefore, openLine, startConversation } from './conversation';
import type { ConversationAction, ConversationState, EndReason, LearnerLine } from './conversation';
import type { ComposerMessage } from './shared/Composer';
import { describeFailure, isAbort } from './shared/failure';

export interface ConversationController {
  state: ConversationState;
  /** True while a reply is being fetched or streamed. */
  replying: boolean;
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

  const handBack = useCallback((line: LearnerLine) => {
    nonce.current += 1;
    setRestored({ text: line.text, via: line.via, ...(line.speech ? { speech: line.speech } : {}), nonce: nonce.current });
  }, []);

  const run = useCallback(
    async (line: LearnerLine) => {
      const controller = new AbortController();
      abort.current = controller;
      const deps = latest.current;
      try {
        const result = await deps.tutor.taskTurn({
          task: deps.content,
          history: historyBefore(current.current, line.id),
          learnerSaid: line.text,
          state: deps.learner,
          context: deps.context,
          signal: controller.signal,
          onDelta: (text) => {
            if (alive.current && !controller.signal.aborted && current.current.pendingId === line.id) dispatch({ type: 'delta', text });
          },
        });
        if (!alive.current || controller.signal.aborted || current.current.pendingId !== line.id) return;
        dispatch({ type: 'reply', result, maxTurns: deps.content.maxTurns });
        const reply = current.current.lines[current.current.lines.length - 1];
        if (reply) latest.current.onReply?.(result, reply.id);
      } catch (error) {
        if (!alive.current || current.current.pendingId !== line.id) return;
        if (controller.signal.aborted || isAbort(error)) {
          // Stopped without our asking (the tutor gave up on its own): the words go back to the composer.
          dispatch({ type: 'withdraw' });
          handBack(line);
          return;
        }
        dispatch({ type: 'fail', failure: describeFailure(error, { title: 'The reply did not arrive', message: 'Your message is safe. Try again in a moment.' }) });
      } finally {
        if (abort.current === controller) abort.current = null;
      }
    },
    [dispatch, handBack],
  );

  const send = useCallback(
    (message: ComposerMessage, hinted: boolean) => {
      const before = current.current;
      dispatch({ type: 'send', text: message.text, via: message.via, ...(message.speech ? { speech: message.speech } : {}), hinted });
      const line = openLine(current.current);
      if (current.current === before || !line || line.status !== 'waiting') return;
      void run(line);
    },
    [dispatch, run],
  );

  const retry = useCallback(() => {
    const before = current.current;
    dispatch({ type: 'retry' });
    const line = openLine(current.current);
    if (current.current === before || !line) return;
    void run(line);
  }, [dispatch, run]);

  const cancel = useCallback(() => {
    const line = openLine(current.current);
    if (!line || current.current.pendingId !== line.id) return;
    // Withdraw first: a tutor that ignores the abort signal must not leave the turn hanging.
    dispatch({ type: 'withdraw' });
    handBack(line);
    abort.current?.abort();
  }, [dispatch, handBack]);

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
      controller?.abort();
    },
    [dispatch],
  );

  return { state, replying: state.pendingId !== null, restored, send, retry, cancel, edit, end };
}
