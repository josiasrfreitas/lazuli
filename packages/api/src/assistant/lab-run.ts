import { logFailure, type FailureDetails } from "./diagnostics.js";
import { currentActor } from "./actor.js";
import { lunaLabEnabled } from "./config.js";

import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import type { AnswerPart } from "./answer.js";
import { createAssistant } from "./engine.js";
import type { LapisEffort } from "./models.js";
import type { History } from "./history.js";
import { labModel } from "./lab-model.js";
import { meter, type Reserve } from "./meter.js";
import type { LapisModelId } from "./models.js";
import { openConversation, type Conversation, type Session } from "./session.js";

import type { Events } from "./tools.js";
const luna: LapisModelId = "gpt-6-luna";
type Input = {
  id: string;
  signal: AbortSignal;
  question: string;
  history: History;
  events: Events;
  reserve?: Reserve;
  model?: LapisModelId;
  reasoning?: LapisEffort;
  failure?: (details: FailureDetails) => void;
  call?: (name: string, input: object) => void;
};
export async function requireLabWorkspace(): Promise<Session["db"]> {
  if (!lunaLabEnabled()) throw new Error("Lab disabled");
  const { db, getDatabaseUrl } = await import("@lazuli/db");
  const url = new URL(getDatabaseUrl());
  if (url.hostname !== "localhost" || url.pathname !== "/lazuli_assistente_motor")
    throw new Error("Lab requires its own local fixture");
  return db;
}
export async function requireLabFixture(session: Session): Promise<void> {
  const db = await requireLabWorkspace();
  if (session.db !== db || session.staffUser?.role !== "SYSTEM_ADMIN")
    throw new Error("Invalid fixture session");
  if (await db.user.count({ where: { NOT: { email: { endsWith: "@lazuli.local" } } } }))
    throw new Error("Unexpected staff directory");
}
async function responder(
  session: Session,
  input: Input,
): Promise<ReturnType<typeof createAssistant>> {
  if (!lunaLabEnabled()) return createAssistant(labModel(), { failure: logFailure, ...input });
  await requireLabFixture(session);
  if (!input.reserve) throw new Error("Missing reservation");
  const { beforeSend, finish, close } = meter(input.model ?? luna, input.reserve);
  const model = createReservedAssistantModel(input.model ?? luna, {
    beforeSend,
    shareTraffic: false,
  });
  return createAssistant(model, { failure: logFailure, ...input, finish, close });
}
export async function runLabTurn(session: Session, input: Input): Promise<AnswerPart[]> {
  if (!session.staffUser) throw new Error("Missing session");
  const { id, question, signal, history, events } = input;
  const conversation = (combined: AbortSignal): Promise<Conversation> =>
    openConversation(session, id, { signal: combined });
  const answer = await responder(session, input);
  return answer(await currentActor(session), { question, history, conversation }, events, signal);
}
