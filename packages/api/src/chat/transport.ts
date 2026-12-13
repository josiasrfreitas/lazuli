import { saoPauloDateOnly } from "@lazuli/domain";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { z } from "@lazuli/validators";
import { safeValidateUIMessages, type LanguageModel } from "ai";

import type { Context } from "../trpc/context.js";
import {
  chatAccessFor,
  isChatViewAsProfile,
  NO_CHAT_ACCESS,
  type ChatAccess,
  type ChatViewAsProfile,
} from "./access.js";
import { DEFAULT_CHAT_MODEL, isChatModelId, type ChatModelId } from "./models.js";
import { streamChatAnswer } from "./run.js";
import { createChatTools, type ChatUIMessage } from "./tools.js";

const MAX_MESSAGES = 40;
const MAX_QUESTION_LENGTH = 1000;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_SERVICE_UNAVAILABLE = 503;

const bodySchema = z.object({
  messages: z.array(z.unknown()).min(1).max(MAX_MESSAGES),
  modelId: z.string().refine(isChatModelId).optional(),
  simulateToolFailure: z.boolean().optional(),
  viewAs: z.string().refine(isChatViewAsProfile).optional(),
});

export type ChatDependencies = {
  /** Returns null when the provider key is not configured. Tests inject a fake model here. */
  createModel: (modelId: ChatModelId) => LanguageModel | null;
  /**
   * Lab only: lets a SYSTEM_ADMIN ask as a simulated profile with less access ("Ver como"). A
   * responder built without it ignores the field, which is what a product route must do.
   */
  allowSimulatedProfile?: boolean;
};

type ChatQuestion = {
  messages: ChatUIMessage[];
  question: string;
  modelId: ChatModelId;
  simulateToolFailure: boolean;
  viewAs: ChatViewAsProfile | undefined;
};

/**
 * Builds the `POST /api/chat` handler. Only an authenticated staff member whose active role is
 * SYSTEM_ADMIN reaches the model: identity is checked before the body is read or a model exists.
 */
export function createChatResponder(
  dependencies: ChatDependencies,
): (context: Context, request: Request) => Promise<Response> {
  return async (context, request) => {
    if (!context.staffUser) return new Response(null, { status: HTTP_UNAUTHORIZED });
    if (context.staffUser.role !== "SYSTEM_ADMIN")
      return new Response(null, { status: HTTP_FORBIDDEN });

    const today = saoPauloDateOnly(context.now ?? new Date());
    const asked = await readQuestion(request, today);
    if (asked === null)
      return Response.json({ message: "Pergunta inválida." }, { status: HTTP_BAD_REQUEST });

    const model = dependencies.createModel(asked.modelId);
    if (model === null)
      return Response.json(
        {
          code: "CHAT_NOT_CONFIGURED",
          message: "O chat ainda não está configurado neste ambiente.",
        },
        { status: HTTP_SERVICE_UNAVAILABLE },
      );

    // Identity was checked above: only a SYSTEM_ADMIN reaches this point, and `chatAccessFor`
    // checks the role again before it lets a simulated profile narrow the access.
    const access: ChatAccess = chatAccessFor(
      context.staffUser,
      dependencies.allowSimulatedProfile === true ? asked.viewAs : undefined,
    );

    return streamChatAnswer({
      messages: asked.messages,
      question: asked.question,
      modelId: asked.modelId,
      simulateToolFailure: asked.simulateToolFailure,
      access,
      db: context.db,
      staffUser: context.staffUser,
      model,
      today,
      clientSignal: request.signal,
      requestId: context.requestId,
    });
  };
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
    modelId: body.data.modelId ?? DEFAULT_CHAT_MODEL,
    simulateToolFailure: body.data.simulateToolFailure ?? false,
    viewAs: body.data.viewAs,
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
