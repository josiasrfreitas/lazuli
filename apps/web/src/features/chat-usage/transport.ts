import type { ChatUIMessage } from "@lazuli/api";
import { DefaultChatTransport } from "ai";

export const transport = new DefaultChatTransport<ChatUIMessage>({
  api: "/api/chat",
  prepareSendMessagesRequest: ({ messages, body }) => {
    const question = messages
      .findLast((message) => message.role === "user")
      ?.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n");
    const sessionId = messages.findLast((message) => message.metadata?.sessionId)?.metadata
      ?.sessionId;
    const headers = new Headers();
    if (typeof body?.modelId === "string") headers.set("x-chat-model", body.modelId);
    return { body: { question, sessionId }, headers };
  },
});
