"use client";

import { chatQuestionSchema } from "@lazuli/validators";
import type { AnswerEvent, ChatModelId } from "@lazuli/api";
import { useEffect, useRef, useState, type RefObject } from "react";

import { withViewTransition } from "../chat-elements/use-chat-session";
import type { AssistantEngine } from "./engine";
import {
  applyEvent,
  askingToRepeat,
  failTurn,
  isGone,
  startTurn,
  stopTurn,
  type Asking,
  type Turn,
} from "./turn";

export type Assistant = {
  /** Changes with "Nova conversa": results of the previous one can no longer be read. */
  conversation: string;
  turns: readonly Turn[];
  /** An answer is arriving: the only thing left to do is stop it. */
  busy: boolean;
  /** The page is still turning into the next view: nothing can be asked until it is there. */
  landing: boolean;
  /** False when the question was not taken, so whoever wrote it can keep it. */
  ask: (question: string) => boolean;
  stop: () => void;
  /** Asks the last question again, in the place of its answer. */
  retry: () => void;
  /** Lets Lápis read a word it hid from the last question, and asks it again. */
  release: (text: string) => void;
  restart: () => void;
};

function newId(): string {
  return globalThis.crypto.randomUUID();
}

type Conversation = { id: string; turns: readonly Turn[] };
type Run = {
  turn: Turn;
  conversation: string;
  /** Chosen when the question was sent: a later choice is for the next one. */
  model: ChatModelId | undefined;
  controller: AbortController;
};

/** What asking again may change; the model is always the one chosen now. */
type Again = { asking?: Asking | null; hidden?: Turn["hidden"]; release?: Turn["release"] };
type Question = Again & { text: string; model: ChatModelId | undefined };

/** An answer the server already has comes back without saying again what it hid. */
function repeated(turn: Turn): Again {
  return { asking: askingToRepeat(turn), hidden: turn.hidden, release: turn.release };
}

function newRun(
  conversation: string,
  { text, model, asking, hidden = [], release = [] }: Question,
): Run {
  const turn = { ...startTurn(newId(), text), hidden, release };
  return {
    turn: asking ? { ...turn, asking } : turn,
    conversation,
    model,
    controller: new AbortController(),
  };
}

/** The turns of `id`: none yet when the screen still shows another conversation. */
function turnsOf(shown: Conversation, id: string): readonly Turn[] {
  return shown.id === id ? shown.turns : [];
}

type Listener = {
  change: (change: (turn: Turn) => Turn) => void;
  /** The answer is over, even if the engine has not closed its stream yet. */
  settle: () => void;
};

/**
 * The answer to one press of a button. Sent again, an asking brings back what the server already
 * has; when it has nothing to bring back, the same press asks anew instead of failing once more.
 */
async function* answers(
  engine: AssistantEngine,
  { run, renew }: { run: Run; renew: (asking: Asking) => void },
): AsyncGenerator<AnswerEvent> {
  const { signal } = run.controller;
  const { asking, question, release } = run.turn;
  const input = { conversation: run.conversation, question, release, model: run.model };
  // Only the first word can say it: after any other, the server is answering it now.
  let mayBeGone = asking.repeated;
  for await (const event of engine.answer({ ...input, turn: asking.id }, signal)) {
    if (!mayBeGone || !isGone(event)) {
      mayBeGone = false;
      yield event;
      continue;
    }
    if (signal.aborted) return;
    const fresh = { id: newId(), repeated: false };
    renew(fresh);
    yield* engine.answer({ ...input, turn: fresh.id }, signal);
    return;
  }
}

/** Follows an answer to its end. Nothing said after a stop reaches the screen. */
async function listen(
  engine: AssistantEngine,
  { run, change, settle }: Listener & { run: Run },
): Promise<void> {
  const { signal } = run.controller;
  const renew = (asking: Asking): void => change((turn) => ({ ...turn, asking }));
  try {
    for await (const event of answers(engine, { run, renew })) {
      if (signal.aborted) return;
      change((turn) => applyEvent(turn, event));
      if (event.type === "done" || event.type === "failed") settle();
    }
  } catch {
    // Said below, as any stream that ends before its answer does.
  }
  // A finished turn ignores this.
  if (!signal.aborted) change((turn) => failTurn(turn, { reason: "connection", lost: true }));
  settle();
}

/**
 * Changes the view inside a view transition, which applies the change later. Until then the
 * decision is kept in `turning`, for a second click in the same instant, and in `landing`, so the
 * page offers nothing that would be refused.
 */
function useReshape(): {
  landing: boolean;
  turning: RefObject<boolean>;
  reshape: (change: () => void) => void;
} {
  const [landing, setLanding] = useState(false);
  const turning = useRef(false);
  function reshape(change: () => void): void {
    turning.current = true;
    setLanding(true);
    withViewTransition(() => {
      turning.current = false;
      setLanding(false);
      change();
    });
  }
  return { landing, turning, reshape };
}

/** The conversation on screen. It lives in the page only: nothing is stored, here or in the tab. */
export function useAssistant(engine: AssistantEngine, model?: ChatModelId): Assistant {
  const [shown, setShown] = useState<Conversation>(() => ({ id: newId(), turns: [] }));
  const { landing, turning, reshape } = useReshape();
  const conversation = useRef(shown.id);
  const running = useRef<Run | null>(null);
  useEffect(() => () => running.current?.controller.abort(), []);

  const { turns } = shown;
  const last = turns.at(-1);

  function update(id: string, change: (turn: Turn) => Turn): void {
    setShown((current) => ({
      ...current,
      turns: current.turns.map((turn) => (turn.id === id ? change(turn) : turn)),
    }));
  }

  /** Takes the only place there is for an answer; null while it is held or the page is turning. */
  function reserve(question: Question): Run | null {
    if (running.current || turning.current) return null;
    running.current = newRun(conversation.current, question);
    return running.current;
  }

  function release(run: Run): void {
    if (running.current === run) running.current = null;
  }

  /** Puts the question on screen and only then listens, so no event comes before its turn. */
  function begin(run: Run, keep: (turns: readonly Turn[]) => readonly Turn[]): void {
    if (run.controller.signal.aborted) return;
    setShown((current) => ({
      id: run.conversation,
      turns: [...keep(turnsOf(current, run.conversation)), run.turn],
    }));
    void listen(engine, {
      run,
      change: (change) => update(run.turn.id, change),
      settle: () => release(run),
    });
  }

  function ask(raw: string): boolean {
    const { data: question } = chatQuestionSchema.safeParse(raw);
    const run = question ? reserve({ text: question, model }) : null;
    if (!run) return false;
    const send = (): void => begin(run, (before) => before);
    // The first question turns the centred composer into a conversation.
    if (turnsOf(shown, run.conversation).length === 0) reshape(send);
    else send();
    return true;
  }

  function stop(): void {
    const run = running.current;
    if (!run) return;
    run.controller.abort();
    release(run);
    update(run.turn.id, stopTurn);
  }

  /** Asks the last question again, in its place. */
  function again(changes: (turn: Turn) => Again): void {
    // The button of a conversation that has just been left has nothing to ask in the new one.
    if (!last || shown.id !== conversation.current) return;
    const run = reserve({ text: last.question, model, ...changes(last) });
    if (run) begin(run, (before) => before.slice(0, -1));
  }

  function restart(): void {
    if (turning.current) return;
    running.current?.controller.abort();
    running.current = null;
    const id = newId();
    conversation.current = id;
    reshape(() => setShown({ id, turns: [] }));
  }

  return {
    conversation: shown.id,
    turns,
    busy: last?.status === "running",
    landing,
    ask,
    stop,
    retry: () => again(repeated),
    release: (term) => again((turn) => ({ release: [...turn.release, term] })),
    restart,
  };
}
