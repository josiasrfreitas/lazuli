import type { ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";

import { chatSessionKey } from "~/lib/chat-session-storage";

import { elementsCopy } from "./copy";

/** The conversation as kept in the tab: the messages and the simulated profile they belong to. */
export type StoredSession = { viewAs: ChatViewAsProfile; messages: ChatUIMessage[] };

const VERSION = 1;
/**
 * Budget for one stored conversation, in characters of JSON. Browsers give an origin about 5 MB of
 * `sessionStorage`; staying well below leaves room for everything else the app keeps there.
 */
export const MAX_STORED_CHARACTERS = 1_500_000;

type Envelope = StoredSession & { version: number };

export function isViewAsProfile(value: string): value is ChatViewAsProfile {
  return Object.hasOwn(elementsCopy.viewAsProfiles, value);
}

function isEnvelope(value: object): value is Envelope {
  return (
    "version" in value &&
    value.version === VERSION &&
    "viewAs" in value &&
    typeof value.viewAs === "string" &&
    isViewAsProfile(value.viewAs) &&
    "messages" in value &&
    Array.isArray(value.messages)
  );
}

/** The conversation stored for this person, or null when there is none or it cannot be read. */
export function readSession(personId: string): StoredSession | null {
  try {
    const raw = globalThis.sessionStorage.getItem(chatSessionKey(personId));
    if (raw === null) return null;
    const parsed: object | null = JSON.parse(raw) as object | null;
    if (parsed === null || !isEnvelope(parsed)) return null;
    return { viewAs: parsed.viewAs, messages: parsed.messages.map(storable) };
  } catch {
    return null;
  }
}

export function clearSession(personId: string): void {
  try {
    globalThis.sessionStorage.removeItem(chatSessionKey(personId));
  } catch {
    // Storage unavailable: nothing was stored.
  }
}

/** Drops the oldest turn: the first question and everything answered to it. */
function withoutOldestTurn(messages: ChatUIMessage[]): ChatUIMessage[] {
  const nextQuestion = messages.findIndex((message, index) => index > 0 && message.role === "user");
  return nextQuestion === -1 ? [] : messages.slice(nextQuestion);
}

/**
 * Stores the conversation, dropping the oldest turns of the stored copy while it is over the
 * budget or the browser refuses the write. The screen keeps every turn; only what a reload brings
 * back gets shorter. Returns how many messages were stored.
 */
export function writeSession(personId: string, session: StoredSession): number {
  let messages = session.messages.map(storable);
  // An empty conversation is stored too: it keeps the simulated profile across a reload.
  for (;;) {
    const serialized = JSON.stringify({ version: VERSION, viewAs: session.viewAs, messages });
    if (serialized.length <= MAX_STORED_CHARACTERS) {
      try {
        globalThis.sessionStorage.setItem(chatSessionKey(personId), serialized);
        return messages.length;
      } catch {
        // Quota exceeded or storage unavailable: try again with fewer turns.
      }
    }
    if (messages.length === 0) break;
    messages = withoutOldestTurn(messages);
  }
  clearSession(personId);
  return 0;
}

const CHART_PLACEHOLDER = "data-chart-placeholder";
function chartPart(part: ChatUIMessage["parts"][number]): ChatUIMessage["parts"][number][] {
  const parts: ChatUIMessage["parts"] = [];
  if (
    part.type === CHART_PLACEHOLDER &&
    (part.data === "enrollmentsByMonth" || part.data === "revenueByMonth")
  )
    parts.push({ type: part.type, data: part.data });
  if (part.type === "tool-enrollmentsByMonth" && part.state === "output-available")
    parts.push({ type: CHART_PLACEHOLDER, data: "enrollmentsByMonth" });
  if (
    part.type === "tool-revenueByMonth" &&
    part.state === "output-available" &&
    part.output.status === "ok"
  )
    parts.push({ type: CHART_PLACEHOLDER, data: "revenueByMonth" });
  return parts;
}
function storable(message: ChatUIMessage): ChatUIMessage {
  const parts: ChatUIMessage["parts"] = [];
  for (const part of message.parts) {
    if (part.type === "text") parts.push({ type: "text", text: part.text });
    else parts.push(...chartPart(part));
  }
  const sessionId = message.metadata?.sessionId;
  return {
    id: message.id,
    role: message.role,
    parts,
    ...(sessionId ? { metadata: { sessionId } } : {}),
  };
}
