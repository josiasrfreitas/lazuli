import { z } from "zod";

/** Empty or whitespace-only means "not configured", as `OPENAI_API_KEY=` in `.env.example`. */
const chatModelEnvironmentSchema = z.object({
  OPENAI_SHARED_TRAFFIC_API_KEY: z.string().trim().optional(),
  OPENAI_API_KEY: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
    }),
});

/** The key is optional: without it the app boots and the chat reports "not configured". */
export function readOpenAiApiKey(
  source?: Record<string, string | undefined>,
  shared = false,
): string | undefined {
  const env = chatModelEnvironmentSchema.parse(source ?? process.env);
  if (!shared) return env.OPENAI_API_KEY;
  const key = env.OPENAI_SHARED_TRAFFIC_API_KEY;
  return key && key !== env.OPENAI_API_KEY ? key : undefined;
}

export function readAnthropicApiKey(
  source: Record<string, string | undefined> = process.env,
): string | undefined {
  return source["ANTHROPIC_API_KEY"]?.trim() || undefined;
}

export function haikuEnabled(source: Record<string, string | undefined> = process.env): boolean {
  return source["CHAT_HAIKU_ENABLED"] === "true";
}
