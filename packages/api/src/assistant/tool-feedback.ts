import type { ModelMessage } from "ai";

export const toolHint: ModelMessage = {
  role: "user",
  content:
    "Chamada inválida. Use apenas consultar ou calcular e envie os argumentos como objeto JSON válido.",
};

// SDK error outputs may include the raw arguments. Remove both halves of the
// rejected call, keeping successful parallel calls and their results together.
export function withoutInvalidCalls(
  messages: ModelMessage[],
  invalid: Set<string>,
): ModelMessage[] {
  if (invalid.size === 0) return messages;
  const safe: ModelMessage[] = [];
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const content = message.content.filter(
        (part) => part.type !== "tool-call" || !invalid.has(part.toolCallId),
      );
      if (content.length > 0) safe.push({ ...message, content });
    } else if (message.role === "tool") {
      const content = message.content.filter(
        (part) => part.type !== "tool-result" || !invalid.has(part.toolCallId),
      );
      if (content.length > 0) safe.push({ ...message, content });
    } else safe.push(message);
  }
  return safe;
}
