import type { ChatRun } from "./run.js";
import { isClaude } from "./models.js";

export function providerOptions(id: string, instructions: string, reasoning: ChatRun["reasoning"]) {
  if (isClaude(id)) return { providerOptions: { anthropic: { instructions } } };
  return {
    providerOptions: { openai: { instructions, store: false, parallelToolCalls: false } },
    reasoning: reasoning ?? ("low" as const),
  };
}
