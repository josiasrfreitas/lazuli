"use client";

import { chatQuestionSchema } from "@lazuli/validators";
import { useEffect, useRef, useState } from "react";

import { withViewTransition } from "../chat-elements/use-chat-session";
import type { AssistantEngine } from "./engine";
import { applyEvent, failTurn, startTurn, stopTurn, type Turn } from "./turn";

export type Assistant = {
  /** Changes with "Nova conversa": results of the previous one can no longer be read. */
  conversation: string;
  turns: readonly Turn[];
  busy: boolean;
  ask: (question: string) => void;
  stop: () => void;
  /** Asks the last question again, in the place of its answer. */
  retry: () => void;
  restart: () => void;
};

function newId(): string {
  return globalThis.crypto.randomUUID();
}

type Conversation = { id: string; turns: readonly Turn[] };
type Run = { turn: Turn; conversation: string; controller: AbortController };

/** The turns of `id`: none yet when the screen still shows another conversation. */
function turnsOf(shown: Conversation, id: string): readonly Turn[] {
  return shown.id === id ? shown.turns : [];
}

type Listener = {
  change: (change: (turn: Turn) => Turn) => void;
  /** The answer is over, even if the engine has not closed its stream yet. */
  settle: () => void;
};

/** Follows an answer to its end. Nothing said after a stop reaches the screen. */
async function listen(
  engine: AssistantEngine,
  { run, change, settle }: Listener & { run: Run },
): Promise<void> {
  const { signal } = run.controller;
  const input = { conversation: run.conversation, question: run.turn.question };
  try {
    for await (const event of engine.answer(input, signal)) {
      if (signal.aborted) return;
      change((turn) => applyEvent(turn, event));
      if (event.type === "done" || event.type === "failed") settle();
    }
  } catch {
    // Said below, as any stream that ends before its answer does.
  }
  // A finished turn ignores this.
  if (!signal.aborted) change((turn) => failTurn(turn, { reason: "connection" }));
  settle();
}

/** The conversation on screen. It lives in the page only: nothing is stored, here or in the tab. */
export function useAssistant(engine: AssistantEngine): Assistant {
  const [shown, setShown] = useState<Conversation>(() => ({ id: newId(), turns: [] }));
  // A view transition applies its change later, so what was already decided is kept here: which
  // conversation questions belong to, and the only answer that may be running.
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

  /** Takes the only place there is for an answer; null while another one holds it. */
  function reserve(question: string): Run | null {
    if (running.current) return null;
    const run = {
      turn: startTurn(newId(), question),
      conversation: conversation.current,
      controller: new AbortController(),
    };
    running.current = run;
    return run;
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

  function ask(raw: string): void {
    const { data: question } = chatQuestionSchema.safeParse(raw);
    const run = question ? reserve(question) : null;
    if (!run) return;
    const send = (): void => begin(run, (before) => before);
    // The first question turns the centred composer into a conversation.
    if (turnsOf(shown, run.conversation).length === 0) withViewTransition(send);
    else send();
  }

  function stop(): void {
    const run = running.current;
    if (!run) return;
    run.controller.abort();
    release(run);
    update(run.turn.id, stopTurn);
  }

  function retry(): void {
    const run = last ? reserve(last.question) : null;
    if (run) begin(run, (before) => before.slice(0, -1));
  }

  function restart(): void {
    running.current?.controller.abort();
    running.current = null;
    const id = newId();
    conversation.current = id;
    // A question asked before this lands has already opened the new conversation.
    withViewTransition(() => setShown((current) => ({ id, turns: turnsOf(current, id) })));
  }

  return {
    conversation: shown.id,
    turns,
    busy: last?.status === "running",
    ask,
    stop,
    retry,
    restart,
  };
}
