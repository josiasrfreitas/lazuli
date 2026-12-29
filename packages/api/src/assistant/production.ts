import { logAnswer, logFailure } from "./diagnostics.js";
import { newRecord, note, type AnswerOutcome, type AnswerRecord } from "./record.js";
import { randomUUID } from "node:crypto";
import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import { currentActor } from "./actor.js";
import type { AnswerDetails, AnswerEvent, ToolDetail } from "./answer.js";
import { decode } from "./parts.js";

import { emit, createAssistant } from "./engine.js";
import { AssistantError } from "./failure.js";
import { input, headers, streamAnswer } from "./http.js";
import { PeriodClosed, begin, enabled, finish, reserve } from "./ledger.js";
import type { StaffUser } from "../trpc/context.js";
import { forModel } from "./history.js";
import { meter } from "./meter.js";
import { mayChooseModel, usualEffort, type LapisEffort, type LapisModelId } from "./models.js";
import { restore, serialize, type Active } from "./persistence.js";
import {
  forgetConversation,
  openConversation,
  type Conversation,
  type Session,
} from "./session.js";
import type { Events } from "./tools.js";

const forbidden = 403,
  badRequest = 400,
  gone = 410;
type RequestTurn = {
  id: string;
  fresh: boolean;
  turn: string;
  question: string;
  model?: LapisModelId | undefined;
  effort?: LapisEffort | undefined;
  signal: AbortSignal;
  send: Events;
};
type Lease = Awaited<ReturnType<typeof begin>>;
type Attempt = {
  lease: Lease;
  request: RequestTurn;
  record: AnswerRecord;
  /** Present only for the developer's account. */
  details?: ToolDetail[] | undefined;
};
function effortOf({ lease, request }: Pick<Attempt, "lease" | "request">): LapisEffort {
  return request.effort ?? usualEffort(lease.model);
}
async function generate(
  session: Session,
  { lease, active, request, record, details }: Attempt & { active: Active },
): Promise<AnswerEvent[]> {
  const { signal, send, question } = request;
  active.history = forModel(active.history, lease.model);
  const { local, history } = active;
  const conversation = (combined: AbortSignal): Promise<Conversation> =>
    openConversation(session, local, { signal: combined });
  const readable = await conversation(signal);
  const catalog = await readable.catalog();
  if (catalog.length === 0) throw new AssistantError("sources");
  const hold = reserve(session, lease);
  let denied: AssistantError | undefined;
  const accounting = meter(lease.model, async (amount) => {
    try {
      return await hold(amount);
    } catch (error) {
      if (error instanceof AssistantError) denied = error;
      throw error;
    }
  });
  const model = createReservedAssistantModel(lease.model, {
    shareTraffic: false,
    beforeSend: accounting.beforeSend,
  });
  const answer = createAssistant(model, {
    ...accounting,
    failure: logFailure,
    reasoning: effortOf({ lease, request }),
    record,
    ...(details ? { details } : {}),
  });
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
  if (denied instanceof PeriodClosed)
    return [
      {
        type: "text",
        position: 0,
        delta:
          "O período de uso mudou durante a resposta. Envie a pergunta de novo para usar o saldo do novo período.",
      },
      { type: "failed", reason: "budget" },
    ];
  if (denied) throw denied;
  signal.throwIfAborted();
  return pending;
}
/** The end of an answer, naming who gave it to who may choose. */
function done(
  { staffUser }: Session,
  answered: { model: string; effort?: LapisEffort },
): AnswerEvent {
  return { type: "done", ...(staffUser && mayChooseModel(staffUser) ? answered : {}) };
}
async function replay(
  session: Session,
  { lease, request }: Pick<Attempt, "lease" | "request">,
): Promise<void> {
  const { id, signal, send, turn } = request;
  const { local, history } = await restore(session, id);
  try {
    const entry = history.archive.find((item) => item.turn === turn);
    if (!entry) throw new AssistantError("expired");
    const conversation = await openConversation(session, local, { signal });
    const results = new Map<string, import("./result.js").Result>();
    const decoded = await decode(entry.answer, { conversation, results, stored: true });
    if (decoded.unknown) throw new AssistantError("expired");
    await emit(decoded, { signal, events: send });
    await send(done(session, { model: lease.model }));
  } finally {
    await forgetConversation(session, local);
  }
}
/** The record in codes plus the whole of each call: what the developer's account is shown. */
function detailsOf(record: AnswerRecord, tools: ToolDetail[]): AnswerDetails {
  return { ...record, tools };
}
function outcomeOf(last: AnswerEvent | undefined): AnswerOutcome {
  if (last?.type === "done") return "delivered";
  return last?.type === "failed" ? last.reason : "failed";
}
/** The events of the answer, with the details, when there are any, right before the last one. */
function ended(
  events: readonly AnswerEvent[],
  { details, end }: { details: AnswerDetails | undefined; end: AnswerEvent },
): AnswerEvent[] {
  const extra: AnswerEvent[] = details ? [{ type: "details", details }] : [];
  const last = events.slice(-1).map((event) => (event.type === "done" ? end : event));
  return [...events.slice(0, -1), ...extra, ...last];
}
async function respond(session: Session, request: RequestTurn): Promise<void> {
  const { id, fresh, turn, model, signal } = request;
  const lease = await begin(session, { sessionId: id, fresh, turn, ...(model ? { model } : {}) });
  if (lease.replay) return replay(session, { lease, request });
  const startedAt = performance.now();
  const record = newRecord();
  let outcome: AnswerOutcome = "failed";
  try {
    outcome = await answerTurn(session, { lease, request, record });
  } catch (error) {
    if (error instanceof AssistantError) outcome = error.reason;
    throw error;
  } finally {
    note(() =>
      logAnswer({
        answer_id: turn,
        model: lease.model,
        effort: effortOf({ lease, request }),
        outcome: signal.aborted && outcome !== "delivered" ? "cancelled" : outcome,
        duration_ms: Math.round(performance.now() - startedAt),
        ...record,
      }),
    );
  }
}
async function answerTurn(
  session: Session,
  { lease, request, record }: Attempt,
): Promise<AnswerOutcome> {
  const details = session.staffUser?.role === "SYSTEM_ADMIN" ? [] : undefined;
  const { id, fresh, signal, send } = request;
  let active: Active | undefined;
  let committed = false;
  try {
    active = await restore(session, fresh ? undefined : id);
    const pending = await generate(session, { lease, active, request, record, details });
    if (pending.at(-1)?.type === "done") {
      active.history.archive.at(-1)!.turn = request.turn;
      const value = await serialize(session, active);
      signal.throwIfAborted();
      await finish(session, {
        lease,
        checkpoint: { ordinal: active.ordinal, value },
        aborted: false,
      });
      committed = true;
    }
    const shown = details && detailsOf(record, details);
    const end = done(session, { model: lease.model, effort: effortOf({ lease, request }) });
    for (const event of ended(pending, { details: shown, end })) await send(event);
    return outcomeOf(pending.at(-1));
  } finally {
    try {
      if (!committed) await finish(session, { lease, aborted: signal.aborted });
    } finally {
      if (active) await forgetConversation(session, active.local);
    }
  }
}
type Data<Type> = Extract<ReturnType<typeof input.parse>, { type: Type }>;
function answerResponse(
  session: Session & { staffUser: StaffUser },
  { data, cancel }: { data: Data<"answer">; cancel: AbortSignal },
): Response {
  // Refused even for what would answer anyway: choosing is not theirs.
  if ((data.model ?? data.effort) && !mayChooseModel(session.staffUser))
    return new Response(null, { status: forbidden });
  const turn = (data.turn ?? randomUUID()).toLowerCase();
  const id = data.conversation?.toLowerCase() ?? turn;
  return streamAnswer({ id, cancel }, (send, signal) =>
    respond(session, {
      id,
      turn,
      send,
      signal,
      question: data.question,
      model: data.model,
      effort: data.effort,
      fresh: !data.conversation,
    }),
  );
}
export async function assistantResponse(session: Session, request: Request): Promise<Response> {
  const { staffUser } = session;
  if (!staffUser || !(await enabled(session.db, staffUser)))
    return new Response(null, { status: forbidden });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: badRequest });
  const data = parsed.data;
  if (data.type === "answer")
    return answerResponse({ ...session, staffUser }, { data, cancel: request.signal });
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
