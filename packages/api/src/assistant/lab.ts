import { chatQuestionSchema } from "@lazuli/validators";
import { z } from "zod";
import { createConversation, openConversation, type Session } from "./session.js";
import { runLabTurn } from "./lab-run.js";
import { labReserve } from "./lab-budget.js";
import type { History } from "./history.js";
import type { AnswerEvent } from "./answer.js";

const unauthorized = 401,
  badRequest = 400,
  conflict = 409;
const maxColumns = 8,
  maxRows = 1000,
  maxPoints = 120,
  pageSize = 25;
const identifier = z.string().uuid();
const input = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("answer"),
    question: chatQuestionSchema,
    conversation: identifier.optional(),
  }),
  z.object({
    type: z.literal("read"),
    conversation: identifier,
    result: z.string().regex(/^r[1-9]\d*$/),
    columns: z.array(z.string()).min(1).max(maxColumns),
    offset: z.number().int().nonnegative().lt(maxRows),
    limit: z.union([z.literal(pageSize), z.literal(maxPoints)]),
    sort: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]) }).optional(),
  }),
]);
const conversations = new Map<string, History>();
const running = new Set<string>();
const headers = { "cache-control": "no-store" };
export async function labResponse(session: Session, request: Request): Promise<Response> {
  if (!session.staffUser) return new Response(null, { status: unauthorized });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: badRequest });
  const data = parsed.data;
  const id = data.conversation ?? (await createConversation(session));
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  if (data.type === "read") {
    const conversation = await openConversation(session, id, { signal });
    return Response.json(await conversation.window(data), { headers });
  }
  if (running.has(id)) return new Response(null, { status: conflict });
  return streamAnswer(session, {
    id,
    controller,
    signal,
    question: data.question,
  });
}
type Stream = {
  id: string;

  controller: AbortController;
  signal: AbortSignal;
  question: string;
};
function streamAnswer(session: Session, { id, controller, signal, question }: Stream): Response {
  const history = conversations.get(id) ?? { messages: [], archive: [] };

  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: AnswerEvent): Promise<void> =>
    writer.write(encoder.encode(JSON.stringify(event) + "\n"));
  running.add(id);
  conversations.set(id, history);
  async function run(): Promise<void> {
    try {
      await runLabTurn(session, {
        id,
        question,
        history,
        signal,
        events: send,
        reserve: labReserve(),
      });
    } catch {
      if (!signal.aborted) await send({ type: "failed", reason: "failed" });
    } finally {
      running.delete(id);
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
