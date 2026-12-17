"use client";

import { chatQuestionSchema } from "@lazuli/validators";
import { useCallback, useEffect, useRef, useState } from "react";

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

/** The conversation on screen. It lives in the page only: nothing is stored, here or in the tab. */
export function useAssistant(engine: AssistantEngine): Assistant {
  const [conversation, setConversation] = useState(newId);
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const update = useCallback((id: string, change: (turn: Turn) => Turn): void => {
    setTurns((current) => current.map((turn) => (turn.id === id ? change(turn) : turn)));
  }, []);

  async function run({ id, question }: Turn): Promise<void> {
    const controller = new AbortController();
    running.current = controller;
    try {
      for await (const event of engine.answer({ conversation, question }, controller.signal)) {
        if (controller.signal.aborted) return;
        update(id, (turn) => applyEvent(turn, event));
      }
      // A stream that ends without saying so was cut; a finished turn ignores this.
      if (!controller.signal.aborted)
        update(id, (turn) => failTurn(turn, { reason: "connection" }));
    } catch {
      if (!controller.signal.aborted)
        update(id, (turn) => failTurn(turn, { reason: "connection" }));
    }
  }

  const last = turns.at(-1);
  const busy = last?.status === "running";

  function ask(raw: string): void {
    const { data: question } = chatQuestionSchema.safeParse(raw);
    if (!question || busy) return;
    const turn = startTurn(newId(), question);
    const send = (): void => setTurns((current) => [...current, turn]);
    // The first question turns the centred composer into a conversation.
    if (turns.length === 0) withViewTransition(send);
    else send();
    void run(turn);
  }

  function stop(): void {
    running.current?.abort();
    if (last) update(last.id, stopTurn);
  }

  function retry(): void {
    if (!last || busy) return;
    const turn = startTurn(newId(), last.question);
    setTurns((current) => [...current.slice(0, -1), turn]);
    void run(turn);
  }

  function restart(): void {
    running.current?.abort();
    withViewTransition(() => {
      setTurns([]);
      setConversation(newId());
    });
  }

  return { conversation, turns, busy, ask, stop, retry, restart };
}
