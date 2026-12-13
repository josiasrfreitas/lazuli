import type { ChatRefusal } from "@lazuli/api";
import { z } from "zod";

const refusalSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("CHAT_NOT_ENABLED"), message: z.string() }),
  z.object({ code: z.literal("CHAT_SESSION_FORBIDDEN"), message: z.string() }),
  z.object({
    code: z.literal("CHAT_LIMIT_REACHED"),
    message: z.string(),
    limit: z.enum(["window", "week"]),
    resetsAt: z.string().datetime(),
  }),
]);

/**
 * The typed refusal of `/api/chat`, read from a failed request. The chat transport puts the
 * response body in the error message; anything else (a network failure, a 500) is not a refusal.
 */
export function chatRefusalOf(error: Error | undefined): ChatRefusal | null {
  if (!error) return null;
  try {
    const parsed = refusalSchema.safeParse(JSON.parse(error.message));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
