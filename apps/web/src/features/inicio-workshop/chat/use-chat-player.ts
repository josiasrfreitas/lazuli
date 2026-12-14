"use client";

import { useCallback, useEffect, useState } from "react";

import { scriptFor, type AnswerPart, type ChatScript, type Turn } from "../fixtures/chat";
import type { ChatScenario, Profile } from "../model";
import { prefersReducedMotion } from "../use-motion";

/*
 * Plays a scripted conversation as if it streamed: the words of the text arrive one by one, then
 * the read's trace runs and each block arrives in turn. Under reduced motion an answer appears
 * whole. The "respondendo" scenario stops mid-way, with a block still pending and Stop shown.
 */

const WORD_MS = 28;
const STEP_MS = 520;

export type LiveTurn = { turn: Turn; step: number; stopped: boolean; limit: number };

/** Steps of one part: its words for text, the trace plus each block for blocks, 2 for a card. */
function partSteps(part: AnswerPart): number {
  if (part.kind === "text") return part.text.split(" ").length;
  if (part.kind === "blocks") return 1 + part.blocks.length;
  return 2;
}

export function turnSteps(turn: Turn): number {
  return turn.answer.reduce((total, part) => total + partSteps(part), 0);
}

/** The step a streaming scenario stops at: text done, trace done, first block in, the rest pending. */
function frozenStep(turn: Turn): number {
  const [text] = turn.answer;
  return (text ? partSteps(text) : 0) + 2;
}

/** How far each part has arrived at `step`: words or blocks shown, and whether it is running. */
export function partProgress(input: {
  turn: Turn;
  step: number;
}): { shown: number; running: boolean }[] {
  let left = input.step;
  return input.turn.answer.map((part) => {
    const total = partSteps(part);
    const used = Math.max(Math.min(left, total), 0);
    left -= total;
    return { shown: used, running: used > 0 && used < total };
  });
}

function liveTurns(script: ChatScript): LiveTurn[] {
  const instant = prefersReducedMotion();
  return script.turns.map((turn, index) => {
    const last = index === script.turns.length - 1;
    const limit = script.streaming && last ? frozenStep(turn) : turnSteps(turn);
    return { turn, step: instant ? limit : 0, stopped: false, limit };
  });
}

/** The kind of part the next step belongs to: words arrive quickly, reads and blocks slowly. */
function nextDelay(live: LiveTurn): number {
  let left = live.step;
  for (const part of live.turn.answer) {
    const total = partSteps(part);
    if (left < total) return part.kind === "text" ? WORD_MS : STEP_MS;
    left -= total;
  }
  return STEP_MS;
}

/**
 * The parent keys this hook's component by scenario and profile, so a new scenario replays its
 * script from the start.
 */
/** One more step for the turn that is playing. */
function advance(active: LiveTurn): (current: LiveTurn[]) => LiveTurn[] {
  return (current) =>
    current.map((live) => (live === active ? { ...live, step: live.step + 1 } : live));
}

export function useChatPlayer(input: { scenario: ChatScenario; profile: Profile }): {
  turns: LiveTurn[];
  busy: boolean;
  script: ChatScript;
  ask: (turn: Turn) => void;
  stop: () => void;
  clear: () => void;
} {
  const script = scriptFor(input);
  const [turns, setTurns] = useState<LiveTurn[]>(() => liveTurns(script));
  const active = turns.find((live) => !live.stopped && live.step < live.limit);
  useEffect(() => {
    if (!active) return;
    const timeout = globalThis.setTimeout(() => setTurns(advance(active)), nextDelay(active));
    return () => globalThis.clearTimeout(timeout);
  }, [active]);

  const last = turns.at(-1);
  const busy = last !== undefined && !last.stopped && last.step < turnSteps(last.turn);
  const ask = useCallback((turn: Turn) => {
    const steps = turnSteps(turn);
    setTurns((current) => [
      ...current.map((live) => ({
        ...live,
        stopped: live.stopped || live.step < turnSteps(live.turn),
      })),
      {
        turn: { ...turn, id: `${turn.id}-${current.length}` },
        step: prefersReducedMotion() ? steps : 0,
        stopped: false,
        limit: steps,
      },
    ]);
  }, []);
  const stop = useCallback(() => {
    setTurns((current) =>
      current.map((live) => ({
        ...live,
        stopped: live.stopped || live.step < turnSteps(live.turn),
      })),
    );
  }, []);
  const clear = useCallback(() => setTurns([]), []);
  return { turns, busy, script, ask, stop, clear };
}
