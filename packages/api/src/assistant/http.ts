import { assistantReadSchema, chatQuestionSchema } from "@lazuli/validators";
import { z } from "zod";
import { AssistantError } from "./failure.js";
import { lapisEfforts, lapisModelIds } from "./models.js";
import type { Events } from "./tools.js";
const identifier = z.string().uuid();
export const input = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("answer"),
    question: chatQuestionSchema,
    turn: identifier.optional(),
    conversation: identifier.optional(),
    model: z.enum(lapisModelIds).optional(),
    effort: z.enum(lapisEfforts).optional(),
  }),
  assistantReadSchema,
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
