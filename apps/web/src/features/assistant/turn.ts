import type {
  AnswerDetails,
  AnswerEvent,
  AnswerFailure,
  AnswerPart,
  LapisEffort,
} from "@lazuli/api";

/*
 * One question and its answer, as the events build it. Pure, so the order of the parts, a stop in
 * the middle and a late event are decided here and not in the components.
 */

export type DataPart = Exclude<AnswerPart, { type: "text" }>;
export type TurnPart = { position: number } & (AnswerPart | { type: "omitted" });
export type Progress =
  | { step: "understanding" | "calculating" }
  | { step: "reading"; subject: string | undefined };

/** What the server knows this answer by. The same one sent again is never charged twice. */
export type Asking = { id: string; repeated: boolean };

export type Turn = {
  id: string;
  asking: Asking;
  question: string;
  status: "running" | "done" | "stopped" | "failed";
  /** The model that answered, when the server names it. */
  model?: string;
  effort?: LapisEffort;
  /** What is being done now; null while the answer itself is arriving. */
  progress: Progress | null;
  parts: readonly TurnPart[];
  failure: {
    reason: AnswerFailure;
    retryAfterSeconds?: number | undefined;
    /** The answer was cut off on the way: the server may have finished it. */
    lost?: boolean;
  } | null;
  /** What the answer did: sent only to the developer's account, kept only on this screen. */
  details?: AnswerDetails;
};

export function startTurn(id: string, question: string): Turn {
  return {
    id,
    asking: { id, repeated: false },
    question,
    status: "running",
    progress: { step: "understanding" },
    parts: [],
    failure: null,
  };
}

/**
 * The asking to send again when nothing says it failed: the server may have answered it, or still
 * be answering it, and gives that answer back. Null once the failure is certain. One already
 * repeated stays, whatever came of it, until the server says it is gone (`isGone`).
 */
export function askingToRepeat({ status, failure, asking }: Turn): Asking | null {
  const unsure = status === "stopped" || failure?.lost === true || failure?.reason === "running";
  return unsure || asking.repeated ? { id: asking.id, repeated: true } : null;
}

/** The server's word that a repeated asking ended without an answer: only a new one helps. */
export function isGone(event: AnswerEvent): boolean {
  return event.type === "failed" && event.reason === "gone";
}

function place(parts: readonly TurnPart[], part: TurnPart): TurnPart[] {
  return [...parts.filter((one) => one.position !== part.position), part].toSorted(
    (left, right) => left.position - right.position,
  );
}

function appendText(turn: Turn, event: Extract<AnswerEvent, { type: "text" }>): Turn {
  const current = turn.parts.find((part) => part.position === event.position);
  const text = (current?.type === "text" ? current.text : "") + event.delta;
  return {
    ...turn,
    progress: null,
    parts: place(turn.parts, { type: "text", position: event.position, text }),
  };
}

export function failTurn(turn: Turn, failure: NonNullable<Turn["failure"]>): Turn {
  return turn.status === "running" ? { ...turn, status: "failed", progress: null, failure } : turn;
}

export function stopTurn(turn: Turn): Turn {
  return turn.status === "running" ? { ...turn, status: "stopped", progress: null } : turn;
}

function withAuthor(turn: Turn, { model, effort }: Pick<Turn, "model" | "effort">): Turn {
  return { ...turn, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

/** An omitted position alone cannot complete a turn. */
function finishTurn(turn: Turn): Turn {
  return hasText(turn) || turn.parts.some((part) => part.type !== "text" && part.type !== "omitted")
    ? { ...turn, status: "done", progress: null }
    : failTurn(turn, { reason: "failed" });
}

/** The turn after one event. A settled turn ignores whatever still arrives. */
export function applyEvent(turn: Turn, event: AnswerEvent): Turn {
  // An event from a newer server matches no case: the answer goes on without it.
  return applyKnown(turn, event) ?? turn;
}
function applyKnown(turn: Turn, event: AnswerEvent): Turn | undefined {
  if (turn.status !== "running") return turn;
  switch (event.type) {
    case "reading": {
      return { ...turn, progress: { step: "reading", subject: event.subject } };
    }
    case "calculating": {
      return { ...turn, progress: { step: "calculating" } };
    }
    case "text": {
      return appendText(turn, event);
    }
    case "part": {
      return {
        ...turn,
        progress: null,
        parts: place(turn.parts, { ...event.part, position: event.position }),
      };
    }
    case "omitted": {
      return {
        ...turn,
        parts: place(turn.parts, { type: "omitted", position: event.position }),
      };
    }
    case "failed": {
      return failTurn(turn, { reason: event.reason, retryAfterSeconds: event.retryAfterSeconds });
    }
    case "details": {
      return withDetails(turn, event.details);
    }
    case "done": {
      return finishTurn(withAuthor(turn, event));
    }
  }
}
/** A developer aid: a malformed one is dropped and the answer goes on. */
function withDetails(turn: Turn, details: AnswerDetails): Turn {
  const { tools, pieces } = details as Partial<AnswerDetails>;
  return Array.isArray(tools) && Array.isArray(pieces) ? { ...turn, details } : turn;
}

export function turnText(turn: Turn): string {
  return turn.parts
    .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
    .filter((text) => text.length > 0)
    .join("\n\n");
}

export function hasText(turn: Turn): boolean {
  return turnText(turn).length > 0;
}
