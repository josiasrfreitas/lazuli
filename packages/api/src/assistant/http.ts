import { limit as maxChartRows } from "./sources/contract.js";
import { chatQuestionSchema } from "@lazuli/validators";
import { z } from "zod";
import { AssistantError } from "./failure.js";
import { lapisModelIds } from "./models.js";
import type { Events } from "./tools.js";
const maxColumns = 8,
  maxRows = 1000,
  maxPoints = 120,
  pageSize = 25,
  maxTerm = 200,
  maxReleases = 20;
const identifier = z.string().uuid();
export const input = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("answer"),
    question: chatQuestionSchema,
    turn: identifier.optional(),
    conversation: identifier.optional(),
    release: z.array(z.string().min(1).max(maxTerm)).max(maxReleases).optional(),
    model: z.enum(lapisModelIds).optional(),
  }),
  z.object({
    type: z.literal("read"),
    conversation: identifier,
    result: z.string().regex(/^r[1-9]\d*$/),
    columns: z.array(z.string()).min(1).max(maxColumns),
    offset: z.number().int().nonnegative().lt(maxRows),
    limit: z.union([z.literal(pageSize), z.literal(maxPoints), z.literal(maxChartRows)]),
    sort: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]) }).optional(),
  }),
]);
export const headers = { "cache-control": "no-store" };
export function streamAnswer(
  { id, cancel }: { id: string; cancel: AbortSignal },
  answer: (send: Events, signal: AbortSignal) => Promise<void>,
): Response {
  const controller = new AbortController();
  const signal = AbortSignal.any([cancel, controller.signal]);
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: Parameters<Events>[0]): Promise<void> =>
    writer.write(encoder.encode(JSON.stringify(event) + "\n"));

  async function run(): Promise<void> {
    try {
      signal.throwIfAborted();
      await answer(send, signal);
    } catch (error) {
      if (!signal.aborted)
        await send({
          type: "failed",
          reason: error instanceof AssistantError ? error.reason : "failed",
        });
    } finally {
      await writer.close();
    }
  }
  void writer.closed.catch(() => controller.abort());
  void run().catch(() => controller.abort());
  signal.addEventListener(
    "abort",
    () => {
      void writer.abort().catch(() => null);
    },
    { once: true },
  );
  return new Response(stream.readable, {
    headers: { ...headers, "content-type": "application/x-ndjson", "x-conversation": id },
  });
}
