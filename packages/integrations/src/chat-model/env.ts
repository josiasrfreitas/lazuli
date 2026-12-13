import { z } from "zod";

/** Empty or whitespace-only means "not configured", as `OPENAI_API_KEY=` in `.env.example`. */
const chatModelEnvironmentSchema = z.object({
  OPENAI_API_KEY: z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
    }),
});

/** The key is optional: without it the app boots and the chat reports "not configured". */
export function readOpenAiApiKey(source?: Record<string, string | undefined>): string | undefined {
  return chatModelEnvironmentSchema.parse(source ?? process.env).OPENAI_API_KEY;
}
