import type { ChatAccess } from "./access.js";
import { CHAT_TOOL_DATA_CLASS, type ChatUIMessage } from "./tools.js";

/**
 * Turns of the conversation sent to the model with each question. The browser keeps and shows the
 * whole session; the model reads only the latest turns, so the cost of a question stays bounded
 * however long the session gets. A turn is one question and everything answered to it.
 */
export const MAX_HISTORY_TURNS = 6;

/** The last `maxTurns` turns, starting at a question from the person. */
export function recentTurns(
  messages: ChatUIMessage[],
  maxTurns: number = MAX_HISTORY_TURNS,
): ChatUIMessage[] {
  const questions = messages.flatMap((message, index) => (message.role === "user" ? [index] : []));
  return messages.slice(questions.at(-maxTurns) ?? 0);
}

/**
 * The history comes from the browser and is not trusted: a result the acting profile may not see
 * (for instance, one obtained earlier under a broader profile) is replaced by the typed refusal,
 * and the text of that same answer is dropped, because it comments on the data that was removed.
 */
export function redactHistory(messages: ChatUIMessage[], access: ChatAccess): ChatUIMessage[] {
  const dataClass = CHAT_TOOL_DATA_CLASS.revenueByMonth;
  if (access.allows(dataClass)) return messages;
  return messages.map((message) => {
    if (message.role !== "assistant") return message;
    let redacted = false;
    const parts = message.parts.map((part) => {
      if (
        part.type !== "tool-revenueByMonth" ||
        part.state !== "output-available" ||
        part.output.status !== "ok"
      )
        return part;
      redacted = true;
      return { ...part, output: { status: "denied" as const, dataClass } };
    });
    return redacted ? { ...message, parts: parts.filter((part) => part.type !== "text") } : message;
  });
}
