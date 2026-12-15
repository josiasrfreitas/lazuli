import { saoPauloDateOnly } from "@lazuli/domain";
import {
  hasAnthropicKey,
  createChatLanguageModel,
  isChatModelConfigured,
} from "@lazuli/integrations/chat-model";
import { chatQuestionSchema, z } from "@lazuli/validators";
import { type LanguageModel } from "ai";

import type { Context } from "../trpc/context.js";
import { chatAccessFor, isChatViewAsProfile, type ChatViewAsProfile } from "./access.js";
import { type ChatLimitState } from "./limits.js";
import { configuredModel } from "./provider.js";
import { isChatModelId, type ChatModelId } from "./models.js";
import { streamChatAnswer } from "./run.js";
import { mayUseChat } from "./settings.js";
import { prismaChatStore, type ChatStore } from "./store.js";
import { readDirectory } from "./person-reads.js";
const PSEUDONYMS_ENABLED = false;
const MAX_BYTES = 8192;
const TOO_LARGE = 413;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVICE_UNAVAILABLE = 503;

const bodySchema = z.strictObject({
  question: chatQuestionSchema,
  sessionId: z.string().uuid().optional(),
});
export type ChatDependencies = {
  isConfigured: () => boolean;
  configuredModel?: (id: ChatModelId, shared: boolean) => boolean;

  /** Returns null when the provider key is not configured. Tests inject a fake model here. */
  createModel: (modelId: ChatModelId, shareTraffic: boolean) => LanguageModel | null;
  /**
   * Lab only: lets a SYSTEM_ADMIN ask as a simulated profile with less access ("Ver como"). A
   * responder built without it ignores the header, which is what a product route must do.
   */
  allowSimulatedProfile?: boolean;
  /** The chat's persistence; tests inject an in-memory store. Defaults to the request's database. */
  createStore?: (db: Context["db"]) => ChatStore;
};

/** The typed refusals of `POST /api/chat`, read by the interface to draw fixed notices. */
export type ChatRefusal =
  | { code: "CHAT_NOT_ENABLED"; message: string }
  | { code: "CHAT_SESSION_FORBIDDEN"; message: string }
  | { code: "CHAT_LIMIT_REACHED"; message: string; limit: "month" | "week"; resetsAt: string };

function refuse(refusal: ChatRefusal, status: number): Response {
  return Response.json(refusal, { status });
}

function limitRefusal(
  state: ChatLimitState & { blockedBy: "week" | "month" },
  systemAdmin: boolean,
): Response {
  if (state.blockedBy === "month" && !systemAdmin) return unavailable();
  const meter = state.blockedBy === "week" ? state.week : state.month;
  return refuse(
    {
      code: "CHAT_LIMIT_REACHED",
      message:
        state.blockedBy === "month"
          ? "A escola atingiu o limite mensal do chat."
          : "Você atingiu o limite de uso do chat.",
      limit: state.blockedBy,
      resetsAt: meter.resetsAt,
    },
    HTTP_TOO_MANY_REQUESTS,
  );
}

type ChatQuestion = {
  question: string;
  modelId: string | undefined;
  simulateToolFailure: boolean;
  viewAs: ChatViewAsProfile | undefined;
  sessionId: string | undefined;
};

function unavailable(): Response {
  return Response.json(
    { code: "CHAT_NOT_CONFIGURED", message: "O chat ainda não está configurado neste ambiente." },
    { status: HTTP_SERVICE_UNAVAILABLE },
  );
}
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
    return beginAnswer({ gate, admitted, request, context });
  };
}
async function beginAnswer({
  gate,
  admitted,
  request,
  context,
}: {
  gate: ChatGate;
  admitted: Admitted;
  request: Request;
  context: Context;
}): Promise<Response> {
  const { asked, model, modelId } = admitted;
  const { dependencies } = gate;

  // Only the lab honours "Ver como", and only for a real SYSTEM_ADMIN (`chatAccessFor` checks the
  // role again); otherwise the profile is ignored and not recorded on the session.
  const viewAs =
    dependencies.allowSimulatedProfile === true && gate.staffUser.role === "SYSTEM_ADMIN"
      ? asked.viewAs
      : undefined;
  const turn = await gate.store
    .startTurn({
      modelId,
      shareTraffic: admitted.shareTraffic,
      masked: PSEUDONYMS_ENABLED,
      staffUser: gate.staffUser,
      sessionId: asked.sessionId,
      access: chatAccessFor(gate.staffUser, viewAs),
      simulatedProfile: viewAs ?? null,
      question: asked.question,
      now: gate.now,
    })
    .catch(() => "failed" as const);
  if (turn === "failed")
    return Response.json(
      { message: "Não foi possível reservar o uso do chat." },
      { status: HTTP_SERVICE_UNAVAILABLE },
    );
  if (turn && "blocked" in turn)
    return limitRefusal(turn.blocked, gate.staffUser.role === "SYSTEM_ADMIN");
  if (turn === null)
    return refuse(
      { code: "CHAT_SESSION_FORBIDDEN", message: "Esta conversa pertence a outra pessoa." },
      HTTP_FORBIDDEN,
    );

  return streamChatAnswer({
    ...(PSEUDONYMS_ENABLED
      ? { privacy: { read: readDirectory, vault: turn.vault, shareTraffic: admitted.shareTraffic } }
      : {}),
    store: gate.store,
    sessionId: turn.sessionId,
    startedAt: gate.now,
    messageId: turn.messageId,
    messages: [...turn.history, { role: "user", content: asked.question }],
    modelId,
    modelFallback: admitted.modelFallback,
    simulateToolFailure: gate.staffUser.role === "SYSTEM_ADMIN" && asked.simulateToolFailure,
    access: chatAccessFor(gate.staffUser, viewAs),
    staffUser: gate.staffUser,
    model,
    today: saoPauloDateOnly(gate.now),
    clientSignal: request.signal,
    requestId: context.requestId,
  });
}

type Admitted = {
  shareTraffic: boolean;
  asked: ChatQuestion;
  model: LanguageModel;
  modelId: ChatModelId;
  modelFallback: boolean;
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

  if (!gate.dependencies.isConfigured()) return unavailable();
  const asked = await readQuestion(request);
  if (asked instanceof Response) return asked;
  const modelId = resolveModel(gate.dependencies, { ...settings, asked: asked.modelId });
  if (!modelId) return unavailable();
  const model = gate.dependencies.createModel(modelId, settings.shareTraffic);
  if (!model) return unavailable();
  return {
    shareTraffic: settings.shareTraffic,
    asked,
    model,
    modelId,
    modelFallback: Boolean(asked.modelId) && asked.modelId !== modelId,
  };
}
function resolveModel(
  dependencies: ChatDependencies,
  settings: {
    asked: string | undefined;
    defaultModelId: ChatModelId;
    offeredModelIds: ChatModelId[];
    shareTraffic: boolean;
  },
): ChatModelId | undefined {
  const configured = (id: ChatModelId): boolean =>
    dependencies.configuredModel?.(id, settings.shareTraffic) ?? true;
  const { asked, defaultModelId, offeredModelIds } = settings;
  if (asked && isChatModelId(asked)) {
    if (!configured(asked)) return undefined;
    if (offeredModelIds.includes(asked)) return asked;
  }
  return configured(defaultModelId) ? defaultModelId : offeredModelIds.find((id) => configured(id));
}
export const chatResponse = createChatResponder({
  configuredModel,
  isConfigured: () => isChatModelConfigured() || hasAnthropicKey(),
  createModel: (modelId, shareTraffic) => createChatLanguageModel(modelId, { shareTraffic }),
  allowSimulatedProfile: true,
});
async function readQuestion(request: Request): Promise<ChatQuestion | Response> {
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > MAX_BYTES) {
      void reader.cancel();
      return new Response(null, { status: TOO_LARGE });
    }
    chunks.push(chunk.value);
  }
  const viewAs = request.headers.get("x-chat-view-as") ?? undefined;
  const body = bodySchema.safeParse(
    await new Response(Buffer.concat(chunks)).json().catch(() => null),
  );
  if (!body.success || (viewAs !== undefined && !isChatViewAsProfile(viewAs)))
    return Response.json({ message: "Pergunta inválida." }, { status: HTTP_BAD_REQUEST });
  return {
    question: body.data.question,
    sessionId: body.data.sessionId,
    modelId: request.headers.get("x-chat-model") ?? undefined,
    simulateToolFailure: request.headers.get("x-chat-failure") === "true",
    viewAs,
  };
}
