import { saoPauloDateOnly } from "@lazuli/domain";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { z } from "@lazuli/validators";
import { safeValidateUIMessages, type LanguageModel } from "ai";

import type { Context } from "../trpc/context.js";
import {
  chatAccessFor,
  isChatViewAsProfile,
  NO_CHAT_ACCESS,
  type ChatViewAsProfile,
} from "./access.js";
import { chatLimitHorizon, chatLimitState, type ChatLimitState } from "./limits.js";
import { isChatModelId, type ChatModelId } from "./models.js";
import { streamChatAnswer } from "./run.js";
import { activeChatPlan, mayUseChat, type ChatPlan } from "./settings.js";
import { prismaChatStore, type ChatStore } from "./store.js";
import { createChatTools, type ChatUIMessage } from "./tools.js";

const MAX_MESSAGES = 40;
const MAX_QUESTION_LENGTH = 1000;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;

const bodySchema = z.object({
  messages: z.array(z.unknown()).min(1).max(MAX_MESSAGES),
  modelId: z.string().refine(isChatModelId).optional(),
  simulateToolFailure: z.boolean().optional(),
  viewAs: z.string().refine(isChatViewAsProfile).optional(),
  sessionId: z.string().uuid().optional(),
});

export type ChatDependencies = {
  /** Returns null when the provider key is not configured. Tests inject a fake model here. */
  createModel: (modelId: ChatModelId) => LanguageModel | null;
  /**
   * Lab only: lets a SYSTEM_ADMIN ask as a simulated profile with less access ("Ver como"). A
   * responder built without it ignores the field, which is what a product route must do.
   */
  allowSimulatedProfile?: boolean;
  /** The chat's persistence; tests inject an in-memory store. Defaults to the request's database. */
  createStore?: (db: Context["db"]) => ChatStore;
};

/** The typed refusals of `POST /api/chat`, read by the interface to draw fixed notices. */
export type ChatRefusal =
  | { code: "CHAT_NOT_ENABLED"; message: string }
  | { code: "CHAT_SESSION_FORBIDDEN"; message: string }
  | { code: "CHAT_LIMIT_REACHED"; message: string; limit: "window" | "week"; resetsAt: string };

function refuse(refusal: ChatRefusal, status: number): Response {
  return Response.json(refusal, { status });
}

function limitRefusal(state: ChatLimitState): Response | null {
  if (state.blockedBy === null) return null;
  const meter = state.blockedBy === "week" ? state.week : state.window;
  return refuse(
    {
      code: "CHAT_LIMIT_REACHED",
      message: "Você atingiu o limite de uso do chat.",
      limit: state.blockedBy,
      resetsAt: (meter.resetsAt ?? new Date()).toISOString(),
    },
    HTTP_TOO_MANY_REQUESTS,
  );
}

type ChatQuestion = {
  messages: ChatUIMessage[];
  question: string;
  /** The model a SYSTEM_ADMIN picked in the lab; ignored for everyone else. */
  modelId: ChatModelId | undefined;
  simulateToolFailure: boolean;
  viewAs: ChatViewAsProfile | undefined;
  sessionId: string | undefined;
};

/**
 * Builds the `POST /api/chat` handler. Before any model call it checks, in order: identity, the
 * chat setting (who may use it), the question, the person's usage limits, and that a session id
 * sent by the browser belongs to the person. Each refusal is typed.
 */
export function createChatResponder(
  dependencies: ChatDependencies,
): (context: Context, request: Request) => Promise<Response> {
  return async (context, request) => {
    if (!context.staffUser) return new Response(null, { status: HTTP_UNAUTHORIZED });
    const gate: ChatGate = {
      dependencies,
      staffUser: context.staffUser,
      store: (dependencies.createStore ?? prismaChatStore)(context.db),
      now: context.now ?? new Date(),
    };
    const admitted = await admit(gate, request);
    if (admitted instanceof Response) return admitted;
    const { asked, model, modelId, plan, limits } = admitted;

    // Only the lab honours "Ver como", and only for a real SYSTEM_ADMIN (`chatAccessFor` checks the
    // role again); otherwise the profile is ignored and not recorded on the session.
    const viewAs =
      dependencies.allowSimulatedProfile === true && gate.staffUser.role === "SYSTEM_ADMIN"
        ? asked.viewAs
        : undefined;
    const turn = await gate.store.startTurn({
      staffUser: gate.staffUser,
      sessionId: asked.sessionId,
      simulatedProfile: viewAs ?? null,
      question: asked.question,
      now: gate.now,
    });
    if (turn === null)
      return refuse(
        { code: "CHAT_SESSION_FORBIDDEN", message: "Esta conversa pertence a outra pessoa." },
        HTTP_FORBIDDEN,
      );

    return streamChatAnswer({
      store: gate.store,
      sessionId: turn.sessionId,
      windowStartedAt: limits.nextWindowStartedAt,
      messages: asked.messages,
      modelId,
      planKey: plan.key,
      simulateToolFailure: asked.simulateToolFailure,
      access: chatAccessFor(gate.staffUser, viewAs),
      staffUser: gate.staffUser,
      model,
      today: saoPauloDateOnly(gate.now),
      clientSignal: request.signal,
      requestId: context.requestId,
    });
  };
}

type Admitted = {
  asked: ChatQuestion;
  model: LanguageModel;
  modelId: ChatModelId;
  plan: ChatPlan;
  limits: ChatLimitState;
};

type ChatGate = {
  dependencies: ChatDependencies;
  staffUser: NonNullable<Context["staffUser"]>;
  store: ChatStore;
  now: Date;
};

/** Every check before a model call except the session's owner; a refusal is the response. */
async function admit(gate: ChatGate, request: Request): Promise<Response | Admitted> {
  const settings = await gate.store.readSettings();
  if (!mayUseChat(settings, gate.staffUser))
    return refuse(
      { code: "CHAT_NOT_ENABLED", message: "O chat não está habilitado para o seu perfil." },
      HTTP_FORBIDDEN,
    );

  const asked = await readQuestion(request, saoPauloDateOnly(gate.now));
  if (asked === null)
    return Response.json({ message: "Pergunta inválida." }, { status: HTTP_BAD_REQUEST });

  // Everyone runs on the school's active plan: its model and its limits. Only a SYSTEM_ADMIN may
  // pick another model in the lab; the run is then recorded with the model that really ran.
  const plan = activeChatPlan(settings);
  const modelId =
    gate.staffUser.role === "SYSTEM_ADMIN" ? (asked.modelId ?? plan.modelId) : plan.modelId;
  const model = gate.dependencies.createModel(modelId);
  if (model === null)
    return Response.json(
      { code: "CHAT_NOT_CONFIGURED", message: "O chat ainda não está configurado neste ambiente." },
      { status: HTTP_SERVICE_UNAVAILABLE },
    );

  // Measured for everyone; a SYSTEM_ADMIN is never blocked. A streaming answer is not stopped.
  const limits = chatLimitState({
    runs: await gate.store.limitRuns(gate.staffUser.id, chatLimitHorizon(gate.now)),
    settings: plan,
    now: gate.now,
    exempt: gate.staffUser.role === "SYSTEM_ADMIN",
  });
  return limitRefusal(limits) ?? { asked, model, modelId, plan, limits };
}

/** The lab's responder: the whole route is the SYSTEM_ADMIN lab, so "Ver como" is accepted. */
export const chatResponse = createChatResponder({
  createModel: (modelId) => createChatLanguageModel(modelId),
  allowSimulatedProfile: true,
});

/** Null when the body is not a valid conversation that ends with a question from the user. */
async function readQuestion(request: Request, today: string): Promise<ChatQuestion | null> {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return null;
  const validated = await safeValidateUIMessages<ChatUIMessage>({
    messages: body.data.messages,
    // Only validates the shape of the history; no tool runs here.
    tools: createChatTools({ today, access: NO_CHAT_ACCESS }),
  });
  if (!validated.success) return null;
  const question = lastUserText(validated.data);
  if (question === null || question.length > MAX_QUESTION_LENGTH) return null;
  return {
    messages: validated.data,
    question,
    modelId: body.data.modelId,
    simulateToolFailure: body.data.simulateToolFailure ?? false,
    viewAs: body.data.viewAs,
    sessionId: body.data.sessionId,
  };
}

/** The question is the text of the last message, which must come from the user. */
function lastUserText(messages: ChatUIMessage[]): string | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  const text = last.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim();
  return text.length === 0 ? null : text;
}
