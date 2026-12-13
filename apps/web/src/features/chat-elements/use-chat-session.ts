"use client";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";
import { DefaultChatTransport } from "ai";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { trpc } from "~/lib/trpc";

import { readSession, writeSession } from "./session-store";

const transport = new DefaultChatTransport<ChatUIMessage>({ api: "/api/chat" });

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Runs a change that reshapes the page inside a view transition, when motion is allowed. */
export function withViewTransition(change: () => void): void {
  const reduced = globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;
  if (reduced || typeof document.startViewTransition !== "function") {
    change();
    return;
  }
  document.startViewTransition(() => flushSync(change));
}

/** What goes in the body of each request besides the messages. */
export type LabSettings = {
  modelId: ChatModelId;
  simulateToolFailure: boolean;
  /** Simulated profile; the server honours it only for a SYSTEM_ADMIN and only to reduce access. */
  viewAs: ChatViewAsProfile;
};

type ChatSession = ReturnType<typeof useChat<ChatUIMessage>> & {
  settings: LabSettings;
  /** The body of the next request: the lab settings and the server's session, once it has one. */
  requestBody: LabSettings & { sessionId?: string };
  setSettings: (settings: LabSettings) => void;
  /** Sends a question with the request body; the first one moves the composer by a view transition. */
  ask: (text: string) => void;
  /** Stops any answer and empties the conversation, here and in the tab's storage. */
  restart: (viewAs?: ChatViewAsProfile) => void;
};

/**
 * The conversation of this tab: restored from `sessionStorage` on mount (client-only, so the caller
 * mounts it after hydration), stored again whenever it is not streaming, and emptied by "Nova
 * conversa" or a change of the simulated profile.
 *
 * The server creates a session on the first question and names it in the answer's metadata; the
 * stored messages carry that id, so a reload continues the same session and an emptied
 * conversation (new conversation, another simulated profile, sign-out) starts a new one. The model
 * still reads the context from the messages sent here, not from the database.
 */
export function useChatSession({
  defaultModelId,
  models,
  personId,
}: {
  defaultModelId: ChatModelId;
  models: { id: ChatModelId }[];
  personId: string;
}): ChatSession {
  const utils = trpc.useUtils();
  const [restored] = useState(() => readSession(personId));
  const [selection, setSettings] = useState<LabSettings>({
    modelId: defaultModelId,
    simulateToolFailure: false,
    viewAs: restored?.viewAs ?? "dev",
  });
  const settings = models.some((model) => model.id === selection.modelId)
    ? selection
    : { ...selection, modelId: defaultModelId };
  const chat = useChat<ChatUIMessage>({
    transport,
    messages: restored?.messages ?? [],
    // The usage row is finalized when the answer ends, so the usage queries are read again then;
    // a refusal may also mean a limit was reached meanwhile.
    onFinish: () => void utils.chat.invalidate(),
    onError: () => void utils.chat.myUsage.invalidate(),
  });

  // Written between answers, not on every streamed chunk: a reload mid-answer keeps the question.
  const { messages, status } = chat;
  useEffect(() => {
    if (status === "streaming") return;
    writeSession(personId, { viewAs: settings.viewAs, messages });
  }, [messages, personId, settings.viewAs, status]);

  function clear(viewAs: ChatViewAsProfile): void {
    void chat.stop();
    chat.setMessages([]);
    chat.clearError();
    setSettings({ ...settings, viewAs });
  }

  // The conversation leaves and the empty composer settles in its place through a view
  // transition (a cross-fade and a slide, done by the browser on transform and opacity); without
  // the API or under reduced motion the change is instant.
  function restart(viewAs: ChatViewAsProfile = settings.viewAs): void {
    withViewTransition(() => clear(viewAs));
  }

  const sessionId = messages.findLast((message) => message.metadata?.sessionId !== undefined)
    ?.metadata?.sessionId;
  const requestBody = sessionId === undefined ? settings : { ...settings, sessionId };
  // The first question turns the centred composer into a conversation: a view transition moves
  // it instead of letting it jump.
  function ask(text: string): void {
    const send = (): void => void chat.sendMessage({ text }, { body: requestBody });
    if (messages.length === 0) withViewTransition(send);
    else send();
  }

  return { ...chat, settings, setSettings, restart, requestBody, ask };
}
