import type { ProviderMetadata } from "ai";
import type { ChatRun } from "./run.js";
import { isClaude } from "./models.js";

export function providerOptions(
  { modelId: id, reasoning }: Pick<ChatRun, "modelId" | "reasoning">,
  instructions: string,
): {
  providerOptions: Record<string, Record<string, string | boolean>>;
  reasoning?: NonNullable<ChatRun["reasoning"]>;
} {
  if (isClaude(id)) return { providerOptions: { anthropic: { instructions } } };
  return {
    providerOptions: { openai: { instructions, store: false, parallelToolCalls: false } },
    reasoning: reasoning ?? "low",
  };
}

export function serviceTier(metadata: ProviderMetadata | undefined): string | undefined {
  const tier = metadata?.["openai"]?.["serviceTier"];
  return typeof tier === "string" ? tier : undefined;
}
