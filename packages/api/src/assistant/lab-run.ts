import { saoPauloDateOnly } from "@lazuli/domain";
import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import type { AnswerPart } from "./answer.js";
import { createAssistant } from "./engine.js";
import type { History } from "./history.js";
import { labModel } from "./lab-model.js";
import { meter, type Reserve } from "./meter.js";
import { openConversation, type Session } from "./session.js";
import { semesterLabel } from "./sources/labels.js";
import type { Events } from "./tools.js";
const luna = "gpt-6-luna";
type Input = {
  id: string;
  signal: AbortSignal;
  question: string;
  history: History;
  events: Events;
  reserve?: Reserve;
  call?: (name: string, input: object) => void;
};
export async function requireLabFixture(session: Session): Promise<void> {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.NODE_ENV === "test" ||
    process.env.LAZULI_ENV !== "local" ||
    process.env.ASSISTANT_LAB_MODEL !== luna
  )
    throw new Error("Lab disabled");
  const { db, getDatabaseUrl } = await import("@lazuli/db");
  const url = new URL(getDatabaseUrl());
  if (
    session.db !== db ||
    url.hostname !== "localhost" ||
    url.pathname !== "/lazuli_assistente_motor" ||
    session.staffUser?.role !== "SYSTEM_ADMIN"
  )
    throw new Error("Lab requires its own local fixture");
  if (await db.user.count({ where: { NOT: { email: { endsWith: "@lazuli.local" } } } }))
    throw new Error("Unexpected staff directory");
}
async function responder(
  session: Session,
  input: Input,
): Promise<ReturnType<typeof createAssistant>> {
  if (process.env.ASSISTANT_LAB_MODEL !== luna || process.env.NODE_ENV === "test")
    return createAssistant(labModel(), input);
  await requireLabFixture(session);
  if (!input.reserve) throw new Error("Missing reservation");
  const { beforeSend, finish } = meter(luna, input.reserve);
  const model = createReservedAssistantModel(luna, { beforeSend, shareTraffic: false });
  return createAssistant(model, { ...input, finish });
}
export async function runLabTurn(session: Session, input: Input): Promise<AnswerPart[]> {
  if (!session.staffUser) throw new Error("Missing session");
  const { id, question, signal, history, events } = input;
  const conversation = await openConversation(session, id, { signal });
  const answer = await responder(session, input);
  const now = session.now ?? new Date();
  const day = new Date(saoPauloDateOnly(now));
  const period = await session.db.period.findFirst({
    where: { deletedAt: null, startDate: { lte: day }, endDate: { gte: day } },
    orderBy: { endDate: "desc" },
    select: { name: true, startDate: true, endDate: true },
  });
  const semester = period ? semesterLabel(period) : "sem semestre vigente";
  return answer(
    { now, role: session.staffUser.role, semester },
    { question, history, conversation },
    events,
    signal,
  );
}
