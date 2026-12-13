import { saoPauloDateOnly } from "@lazuli/domain";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { z } from "@lazuli/validators";
import { safeValidateUIMessages, type LanguageModel } from "ai";

import type { Context } from "../trpc/context.js";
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
});

export type ChatDependencies = {
  /** Returns null when the provider key is not configured. Tests inject a fake model here. */
  createModel: (modelId: ChatModelId) => LanguageModel | null;
};

type ChatQuestion = {
  messages: ChatUIMessage[];
  question: string;
  modelId: ChatModelId;
  simulateToolFailure: boolean;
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

    return streamChatAnswer({
      ...asked,
      db: context.db,
      staffUser: context.staffUser,
      model,
      today,
      clientSignal: request.signal,
      requestId: context.requestId,
    });
  };
}

export const chatResponse = createChatResponder({
  createModel: (modelId) => createChatLanguageModel(modelId),
});

/** Null when the body is not a valid conversation that ends with a question from the user. */
async function readQuestion(request: Request, today: string): Promise<ChatQuestion | null> {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return null;
  const validated = await safeValidateUIMessages<ChatUIMessage>({
    messages: body.data.messages,
    tools: createChatTools({ today }),
  });
  if (!validated.success) return null;
  const question = lastUserText(validated.data);
  if (question === null || question.length > MAX_QUESTION_LENGTH) return null;
  return {
    messages: validated.data,
    question,
    modelId: body.data.modelId ?? DEFAULT_CHAT_MODEL,
    simulateToolFailure: body.data.simulateToolFailure ?? false,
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
