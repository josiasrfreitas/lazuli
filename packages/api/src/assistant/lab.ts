import { input, headers, streamAnswer } from "./http.js";
import { labHistory, createConversation, openConversation, type Session } from "./session.js";
import { runLabTurn } from "./lab-run.js";
import { labReserve } from "./lab-budget.js";

const unauthorized = 401,
  badRequest = 400,
  conflict = 409;

const running = new Set<string>();
export async function labResponse(session: Session, request: Request): Promise<Response> {
  if (!session.staffUser) return new Response(null, { status: unauthorized });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: badRequest });
  const data = parsed.data;
  const id = data.conversation ?? (await createConversation(session));
  if (data.type === "read") {
    const conversation = await openConversation(session, id, { signal: request.signal });
    return Response.json(await conversation.window(data), { headers });
  }
  if (running.has(id)) return new Response(null, { status: conflict });
  return streamAnswer({ id, cancel: request.signal }, async (events, signal) => {
    running.add(id);

    try {
      await runLabTurn(session, {
        id,
        question: data.question,
        history: await labHistory(session, id),
        signal,
        events,
        reserve: labReserve(),
      });
    } finally {
      running.delete(id);
    }
  });
}
