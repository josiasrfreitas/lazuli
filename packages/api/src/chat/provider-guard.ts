import { FRAMING_TOKENS, MAX_CHAT_INPUT_TOKENS } from "@lazuli/integrations/chat-model";
import { wrapLanguageModel, type LanguageModel } from "ai";
import { MAX_OUTPUT_TOKENS } from "./budget.js";
import type { ProtectionCounts } from "./protection.js";

type GuardedModel = ReturnType<typeof wrapLanguageModel>;
type Result = Awaited<ReturnType<GuardedModel["doStream"]>>;
type Part = Result["stream"] extends ReadableStream<infer Chunk> ? Chunk : never;
type Usage = Extract<Part, { type: "finish" }>["usage"];

function within(
  limit: number,
  group: { total: number | undefined; parts: (number | undefined)[] },
): boolean {
  const { total, parts } = group;
  const valid = [total, ...parts].every(
    (value) => value === undefined || (Number.isSafeInteger(value) && value >= 0 && value <= limit),
  );
  let sum = 0;
  for (const part of parts) sum += part ?? 0;
  return valid && sum <= (total ?? limit);
}

function possible(usage: Usage, inputLimit: number): boolean {
  const { inputTokens: input, outputTokens: output } = usage;
  return (
    within(inputLimit, {
      total: input.total,
      parts: [input.noCache, input.cacheRead, input.cacheWrite],
    }) && within(MAX_OUTPUT_TOKENS, { total: output.total, parts: [output.text, output.reasoning] })
  );
}

function inputCeiling(result: Result): number {
  const body = result.request?.body;
  // Scripted models have no HTTP request. The real adapter exposes the serialized request.
  if (body === undefined) return MAX_CHAT_INPUT_TOKENS;
  const bytes = Buffer.byteLength(typeof body === "string" ? body : JSON.stringify(body));
  return Math.min(MAX_CHAT_INPUT_TOKENS, bytes + FRAMING_TOKENS);
}

const MAX_ID = 128;
const MAX_ARGUMENTS = 2048;
const MAX_CONTENT = 8192;

// Runs before the SDK parses tool arguments or dispatches a call. Share the budget across repair.
class AnswerBudget {
  remaining = MAX_CONTENT;
  argumentsSeen = 0;
  readonly ids = new Set<string>();

  private countId(id: string): void {
    if (id.length > MAX_ID) throw new Error("Oversized chat id");
    // The same text id accompanies every delta. Fragmentation must not change the limit.
    if (!this.ids.has(id)) {
      this.ids.add(id);
      this.remaining -= id.length;
    }
  }

  private checkArguments(part: Part): void {
    if (part.type === "tool-input-start") this.argumentsSeen = 0;
    if (part.type === "tool-input-delta") this.argumentsSeen += part.delta.length;
    if (part.type === "tool-call" && part.input.length > MAX_ARGUMENTS)
      throw new Error("Oversized chat tool arguments");
    if (this.argumentsSeen > MAX_ARGUMENTS) throw new Error("Oversized chat tool delta");
  }

  consume(part: Part): void {
    this.checkArguments(part);
    if ("toolCallId" in part) this.countId(part.toolCallId);
    if ("id" in part && part.id) this.countId(part.id);
    if ("delta" in part) this.remaining -= part.delta.length;
    if (part.type === "tool-call") this.remaining -= part.input.length;
    if (this.remaining < 0) throw new Error("Chat content budget exceeded");
  }
}

export function guardProvider(model: LanguageModel, counts: ProtectionCounts): GuardedModel {
  if (typeof model === "string") throw new Error("Expected a configured chat model");
  const budget = new AnswerBudget();
  return wrapLanguageModel({
    model,
    middleware: {
      wrapStream: async ({ doStream }) => {
        const result = await doStream();
        const ceiling = inputCeiling(result);
        let finished = false;
        const stream = result.stream.pipeThrough(
          new TransformStream<Part, Part>({
            transform(part, controller) {
              if (finished) throw new Error("Unexpected event after chat completion");
              budget.consume(part);
              finished = part.type === "finish";
              if (part.type === "finish" && !possible(part.usage, ceiling)) {
                counts.invalidUsage++;
                throw new Error("Invalid chat usage");
              }
              controller.enqueue(part);
            },
          }),
        );
        return { ...result, stream };
      },
    },
  });
}
