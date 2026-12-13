"use client";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";
import { DefaultChatTransport } from "ai";
import { useEffect, useState } from "react";

import { trpc } from "~/lib/trpc";

import { readSession, writeSession } from "./session-store";

const transport = new DefaultChatTransport<ChatUIMessage>({ api: "/api/chat" });

/** What goes in the body of each request besides the messages. */
export type LabSettings = {
  modelId: ChatModelId;
  simulateToolFailure: boolean;
  /** Simulated profile; the server honours it only for a SYSTEM_ADMIN and only to reduce access. */
  viewAs: ChatViewAsProfile;
};

type ChatSession = ReturnType<typeof useChat<ChatUIMessage>> & {
  settings: LabSettings;
  setSettings: (settings: LabSettings) => void;
  /** Stops any answer and empties the conversation, here and in the tab's storage. */
  restart: (viewAs?: ChatViewAsProfile) => void;
};

/**
 * The conversation of this tab: restored from `sessionStorage` on mount (client-only, so the caller
 * mounts it after hydration), stored again whenever it is not streaming, and emptied by "Nova
 * conversa" or a change of the simulated profile. The server keeps nothing of it.
 */
export function useChatSession({
  defaultModelId,
  personId,
}: {
  defaultModelId: ChatModelId;
  personId: string;
}): ChatSession {
  const utils = trpc.useUtils();
  const [restored] = useState(() => readSession(personId));
  const [settings, setSettings] = useState<LabSettings>({
    modelId: defaultModelId,
    simulateToolFailure: false,
    viewAs: restored?.viewAs ?? "dev",
  });
  const chat = useChat<ChatUIMessage>({
    transport,
    messages: restored?.messages ?? [],
    // The ledger row is written when the answer ends, so the usage queries are read again then.
    onFinish: () => {
      void utils.chat.usageByPersonDay.invalidate();
      void utils.chat.usageByPerson.invalidate();
    },
  });

  // Written between answers, not on every streamed chunk: a reload mid-answer keeps the question.
  const { messages, status } = chat;
  useEffect(() => {
    if (status === "streaming") return;
    writeSession(personId, { viewAs: settings.viewAs, messages });
  }, [messages, personId, settings.viewAs, status]);

  function restart(viewAs: ChatViewAsProfile = settings.viewAs): void {
    void chat.stop();
    chat.setMessages([]);
    chat.clearError();
    setSettings({ ...settings, viewAs });
  }

  return { ...chat, settings, setSettings, restart };
}
