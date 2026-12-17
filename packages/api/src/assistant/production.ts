import { randomUUID } from "node:crypto";
import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import { currentActor } from "./actor.js";
import type { AnswerEvent } from "./answer.js";
import { createAssistant } from "./engine.js";
import { AssistantError } from "./failure.js";
import { input, headers, streamAnswer } from "./http.js";
import { begin, enabled, finish, modelId, reserve } from "./ledger.js";
import { meter } from "./meter.js";
import { restore, serialize, type Active } from "./persistence.js";
import { forgetConversation, openConversation, type Session } from "./session.js";
import type { Events } from "./tools.js";

const forbidden = 403,
  badRequest = 400,
  gone = 410;
type RequestTurn = {
  id: string;
  fresh: boolean;
  question: string;
  signal: AbortSignal;
  send: Events;
};
type Lease = Awaited<ReturnType<typeof begin>>;
async function generate(
  session: Session,
  { lease, active, request }: { lease: Lease; active: Active; request: RequestTurn },
): Promise<AnswerEvent[]> {
  const { signal, send, question } = request;
  const { local, history } = active;
  const conversation = await openConversation(session, local, { signal });
  const catalog = await conversation.catalog();
  if (catalog.length === 0) throw new AssistantError("sources");
  const hold = reserve(session, lease);
  let denied: AssistantError | undefined;
  const accounting = meter(modelId, async (amount) => {
    try {
      return await hold(amount);
    } catch (error) {
      if (error instanceof AssistantError) denied = error;
      throw error;
    }
  });
  const model = createReservedAssistantModel(modelId, {
    shareTraffic: false,
    beforeSend: accounting.beforeSend,
  });
  const answer = createAssistant(model, accounting);
  const pending: AnswerEvent[] = [];
  await answer(
    await currentActor(session),
    { conversation, history, question },
    async (event) => {
      if (event.type === "reading" || event.type === "calculating") await send(event);
      else pending.push(event);
    },
    signal,
  );
  if (denied) throw denied;
  signal.throwIfAborted();
  return pending;
}
async function respond(session: Session, request: RequestTurn): Promise<void> {
  const { id, fresh, signal, send } = request;
  const lease = await begin(session, { sessionId: id, fresh });
  let active: Active | undefined;
  let committed = false;
  try {
    active = await restore(session, fresh ? undefined : id);
    const pending = await generate(session, { lease, active, request });
    if (pending.at(-1)?.type === "done") {
      const value = await serialize(session, active);
      signal.throwIfAborted();
      await finish(session, {
        lease,
        checkpoint: { ordinal: active.ordinal, value },
        aborted: false,
      });
      committed = true;
    }
    for (const event of pending) await send(event);
  } finally {
    try {
      if (!committed) await finish(session, { lease, aborted: signal.aborted });
    } finally {
      if (active) await forgetConversation(session, active.local);
    }
  }
}
export async function assistantResponse(session: Session, request: Request): Promise<Response> {
  if (!session.staffUser || !(await enabled(session.db, session.staffUser)))
    return new Response(null, { status: forbidden });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: badRequest });
  const data = parsed.data;
  if (data.type === "answer") {
    const id = data.conversation ?? randomUUID();
    return streamAnswer({ id, cancel: request.signal }, (send, signal) =>
      respond(session, { id, send, signal, question: data.question, fresh: !data.conversation }),
    );
  }
  try {
    const { local } = await restore(session, data.conversation);
    try {
      const conversation = await openConversation(session, local, { signal: request.signal });
      return Response.json(await conversation.window({ ...data, conversation: local }), {
        headers,
      });
    } finally {
      await forgetConversation(session, local);
    }
  } catch (error) {
    return new Response(null, { status: error instanceof AssistantError ? gone : forbidden });
  }
}
