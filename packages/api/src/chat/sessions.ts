import { z } from "@lazuli/validators";

import type { Context } from "../trpc/context.js";

type Db = Context["db"];

const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 10;

export const chatSessionsInputSchema = z.object({
  staffUserId: z.string().uuid(),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  /** The id of the last session of the previous page. */
  cursor: z.string().uuid().optional(),
});

export type ChatSessionRecord = {
  id: string;
  createdAt: Date;
  lastActiveAt: Date;
  role: string;
  simulatedProfile: string | null;
  title: string | null;
  messages: {
    position: number;
    role: "USER" | "ASSISTANT";
    text: string;
    modelId: string | null;
    tokens: number | null;
    toolCalls: {
      toolName: string;
      input: object;
      dataClass: string | null;
      outcome: "OK" | "DENIED" | "ERROR";
    }[];
  }[];
};

/**
 * One person's sessions, most recently active first, with their messages and the tool calls of
 * each answer: what was asked and which queries ran. Aggregate memory is not part of the audit UI.
 */
export async function listChatSessions(
  db: Db,
  input: z.infer<typeof chatSessionsInputSchema>,
): Promise<{ items: ChatSessionRecord[]; nextCursor: string | null }> {
  const rows = await db.chatSession.findMany({
    where: { staffUserId: input.staffUserId, deletedAt: null },
    orderBy: [{ lastActiveAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    ...(input.cursor === undefined ? {} : { cursor: { id: input.cursor }, skip: 1 }),
    select: {
      id: true,
      createdAt: true,
      lastActiveAt: true,
      role: true,
      simulatedProfile: true,
      title: true,
      messages: {
        where: { deletedAt: null },
        orderBy: { position: "asc" },
        select: {
          position: true,
          role: true,
          text: true,
          usage: { select: { modelId: true, inputTokens: true, outputTokens: true } },
          toolCalls: {
            orderBy: { position: "asc" },
            select: { toolName: true, input: true, dataClass: true, outcome: true },
          },
        },
      },
    },
  });
  const page = rows.slice(0, input.limit);
  return {
    items: page.map((session) => ({
      ...session,
      messages: session.messages.map((message) => ({
        position: message.position,
        role: message.role,
        text: message.role === "USER" ? message.text : "Resposta privada",
        modelId: message.usage?.modelId ?? null,
        tokens:
          message.usage === null ? null : message.usage.inputTokens + message.usage.outputTokens,
        toolCalls: message.toolCalls.map((call) => ({
          ...call,
          input:
            typeof call.input === "object" && call.input !== null ? auditFields(call.input) : {},
        })),
      })),
    })),
    nextCursor: rows.length > input.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

function auditFields(input: object): object {
  return Object.fromEntries(Object.entries(input).filter(([key]) => key !== "evidence"));
}
