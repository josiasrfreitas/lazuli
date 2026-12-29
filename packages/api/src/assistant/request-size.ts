import type { ModelMessage } from "ai";
import type { JsonValue } from "../catalog/definition.js";
import { toolHint, withoutInvalidCalls } from "./tool-feedback.js";

/**
 * Bytes of conversation in one request. The provider client refuses a request above 128 KiB, and
 * the instructions, the tools and the answer format take about 32 KiB of them.
 */
export const conversationLimit = 88_000;
const worthShrinking = 1000;
const notice =
  "Linhas omitidas para caber no pedido. Para usá-las de novo, chame calcular com este id.";

type Value = Record<string, JsonValue>;
const kept = ["id", "nome", "colunas", "total", "filtros", "corte"] as const;

/** Results travel as text inside the request, so their quotes are escaped once more. */
function sizeOf(message: ModelMessage): number {
  const body = JSON.stringify(message, (key, value: JsonValue) => {
    // Sealed reasoning has a limit of its own.
    if (key === "reasoningEncryptedContent") return "";
    return key === "value" && typeof value === "object" ? JSON.stringify(value) : value;
  });
  return Buffer.byteLength(body);
}
function outline(value: Value): Value {
  return {
    ...Object.fromEntries(kept.map((key) => [key, value[key] ?? null])),
    aviso: notice,
  };
}
function shrunk(message: ModelMessage): ModelMessage {
  if (message.role !== "tool") return message;
  const content = message.content.map((piece) => {
    if (piece.type !== "tool-result" || piece.output.type !== "json") return piece;
    const value = piece.output.value as Value | null;
    if (typeof value?.id !== "string" || JSON.stringify(value).length < worthShrinking)
      return piece;
    return { ...piece, output: { ...piece.output, value: outline(value) } };
  });
  return { ...message, content };
}
/**
 * The same conversation, with the oldest results reduced to what they are until it fits. The rows
 * stay saved: a calculation over the same id still reads them. The last results are kept whole,
 * because the model has not seen them yet.
 */
export function fitted(messages: ModelMessage[], limit = conversationLimit): ModelMessage[] {
  const sizes = messages.map((message) => sizeOf(message));
  let total = sizes.reduce((sum, size) => sum + size, 0);
  if (total <= limit) return messages;
  const unseen = messages.findLastIndex((message) => message.role !== "tool");
  return messages.map((message, index) => {
    if (total <= limit || index > unseen || message.role !== "tool") return message;
    const smaller = shrunk(message);
    total -= sizes[index]! - sizeOf(smaller);
    return smaller;
  });
}

/** Said with the last step, so that what is missing is not blamed on the school's data. */
const lastStep: ModelMessage = {
  role: "user",
  content:
    "Não há mais consultas nesta resposta. Entregue o que já foi calculado. Se faltar alguma parte do pedido, diga qual não coube nesta resposta e que dá para pedir só ela em seguida, sem dizer que faltam dados nem falar em limites, passos ou consultas.",
};

/** What one step sends: the conversation that fits, and what the model has to know about the step. */
export function stepMessages(
  input: ModelMessage[],
  { invalid, closing }: { invalid: Set<string>; closing: boolean },
): ModelMessage[] {
  return [
    ...fitted(withoutInvalidCalls(input, invalid)),
    ...(invalid.size > 0 ? [toolHint] : []),
    ...(closing ? [lastStep] : []),
  ];
}
