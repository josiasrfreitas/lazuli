import { saoPauloDateOnly } from "@lazuli/domain";
import { chatQuestionSchema } from "@lazuli/validators";
import { z } from "zod";
import {
  createConversation,
  openConversation,
  type Session,
  type Conversation,
} from "./session.js";
import { labModel } from "./lab-model.js";
import { createAssistant } from "./engine.js";
import type { History } from "./history.js";
import type { AnswerEvent } from "./answer.js";
import { semesterLabel } from "./sources/labels.js";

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
async function semester(session: Session, now: Date): Promise<string> {
  const day = new Date(saoPauloDateOnly(now));
  const period = await session.db.period.findFirst({
    where: { deletedAt: null, startDate: { lte: day }, endDate: { gte: day } },
    orderBy: { endDate: "desc" },
    select: { name: true, startDate: true, endDate: true },
  });
  return period ? semesterLabel(period) : "sem semestre vigente";
}

export async function labResponse(session: Session, request: Request): Promise<Response> {
  if (!session.staffUser) return new Response(null, { status: unauthorized });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: badRequest });
  const data = parsed.data;
  const id = data.conversation ?? (await createConversation(session));
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  const conversation = await openConversation(session, id, { signal });
  if (data.type === "read") return Response.json(await conversation.window(data), { headers });
  if (running.has(id)) return new Response(null, { status: conflict });
  return streamAnswer(session, {
    id,
    conversation,
    controller,
    signal,
    question: data.question,
    role: session.staffUser.role,
  });
}
type Stream = {
  id: string;
  conversation: Conversation;
  controller: AbortController;
  signal: AbortSignal;
  question: string;
  role: string;
};
function streamAnswer(
  session: Session,
  { id, conversation, controller, signal, question, role }: Stream,
): Response {
  const history = conversations.get(id) ?? { messages: [], archive: [] };
  const now = session.now ?? new Date();

  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: AnswerEvent): Promise<void> =>
    writer.write(encoder.encode(JSON.stringify(event) + "\n"));
  running.add(id);
  conversations.set(id, history);
  async function run(): Promise<void> {
    try {
      const actor = { now, role, semester: await semester(session, now) };
      await createAssistant(labModel())(actor, { question, history, conversation }, send, signal);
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
