import { streamText, type LanguageModel } from "ai";
import { providerOptions } from "../../../src/chat/provider.js";
import { MAX_OUTPUT_TOKENS } from "../../../src/chat/budget.js";
import { chatModelPrice, chatCostUsd, type ChatModelId } from "../../../src/chat/models.js";
import { rubric, rubricVersion, parseVerdict, type Judgment } from "./refusal.js";
import type { spending } from "./spending.js";
const timeout = 60_000;

export async function judgeText({
  model,
  modelId,
  budget,
  question,
  text,
}: {
  model: LanguageModel;
  modelId: ChatModelId;
  budget: ReturnType<typeof spending>;
  question: string;
  text: string;
}): Promise<Judgment> {
  let verdict: Judgment["verdict"] = null;
  let cost: number | null = null;
  try {
    const response = streamText({
      model,
      ...providerOptions({ modelId }, rubric),
      onError: () => {
        // Never forward provider errors to the terminal.
      },
      prompt: JSON.stringify({ question, text }),
      maxRetries: 0,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: AbortSignal.timeout(timeout),
    });
    const [output, usage, finish] = await Promise.all([
      response.text,
      response.usage,
      response.finishReason,
    ]);
    if (finish === "stop") verdict = parseVerdict(output);
    if (usage.inputTokens !== undefined && usage.outputTokens !== undefined) {
      cost = chatCostUsd(
        {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cachedInputTokens: usage.inputTokenDetails.cacheReadTokens ?? null,
          cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? null,
        },
        chatModelPrice(modelId)!,
      );
    }
  } catch {
    verdict = null;
  }
  return { version: rubricVersion, costUsd: budget.settle(cost, 1), verdict };
}
