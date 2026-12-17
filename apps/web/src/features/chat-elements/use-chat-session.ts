"use client";

import { chatQuestionSchema } from "@lazuli/validators";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage } from "@lazuli/api";
import { transport } from "../chat-usage/transport";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { trpc } from "~/lib/trpc";

import { readSession, writeSession } from "./session-store";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Runs a change that reshapes the page inside a view transition, when motion is allowed. */
export function withViewTransition(change: () => void): void {
  const reduced = globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;
  if (reduced || typeof document.startViewTransition !== "function") {
    change();
    return;
  }
  const transition = document.startViewTransition(() => flushSync(change));
  // Starting another transition skips the previous animation but still applies its update.
  void Promise.allSettled([transition.ready, transition.finished, transition.updateCallbackDone]);
}

/** Sent as headers with each question. */
type ChatSettings = { modelId: ChatModelId };

type ChatSession = ReturnType<typeof useChat<ChatUIMessage>> & {
  settings: ChatSettings;
  setSettings: (settings: ChatSettings) => void;
  /** Sends a question with the request body; the first one moves the composer by a view transition. */
  ask: (text: string) => void;
  /** Stops any answer and empties the conversation, here and in the tab's storage. */
  restart: () => void;
};

function noop(): void {}
function subscribeToNothing(): () => void {
  return noop;
}

/**
 * The conversation of this tab: restored from `sessionStorage` on mount (or, on a page drawn by the
 * server, right after hydration and before the browser paints again), stored again whenever it is not streaming, and emptied by "Nova
 * conversa".
 *
 * The server creates a session on the first question and names it in the answer's metadata; the
 * stored messages carry that id, so a reload continues the same session and an emptied
 * conversation (new conversation, sign-out) starts a new one. The server reads context from the stored session.
 */
export function useChatSession({
  defaultModelId,
  models,
  personId,
}: {
  defaultModelId: ChatModelId;
  models: { id: ChatModelId; unavailable?: boolean }[];
  personId: string;
}): ChatSession {
  const utils = trpc.useUtils();
  // False only while hydrating: the stored conversation is not in the server's drawing.
  const inBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [restored] = useState(() => (inBrowser ? readSession(personId) : null));
  const pendingRestore = useRef(!inBrowser);
  // Nothing chosen yet follows the default, which may arrive after the page opens.
  const [selection, setSettings] = useState<{ modelId: ChatModelId | null }>({ modelId: null });
  const chosen = models.find((model) => model.id === selection.modelId && !model.unavailable);
  const settings: ChatSettings = { modelId: chosen?.id ?? defaultModelId };
  const chat = useChat<ChatUIMessage>({
    transport,
    messages: restored ?? [],
    // The usage row is finalized when the answer ends, so the usage queries are read again then;
    // a refusal may also mean a limit was reached meanwhile.
    onFinish: () => void utils.chat.invalidate(),
    onError: () => void utils.chat.invalidate(),
  });

  // Written between answers, not on every streamed chunk: a reload mid-answer keeps the question.
  const { messages, setMessages, status } = chat;
  useLayoutEffect(() => {
    if (!pendingRestore.current) return;
    pendingRestore.current = false;
    const stored = readSession(personId);
    if (!stored) return;
    setMessages(stored);
  }, [personId, setMessages]);
  useEffect(() => {
    if (status === "streaming") return;
    writeSession(personId, messages);
  }, [messages, personId, status]);

  function clear(): void {
    void chat.stop();
    chat.setMessages([]);
    chat.clearError();
  }

  // The conversation leaves and the empty composer settles in its place through a view
  // transition (a cross-fade and a slide, done by the browser on transform and opacity); without
  // the API or under reduced motion the change is instant.
  function restart(): void {
    withViewTransition(clear);
  }

  // The first question turns the centred composer into a conversation: a view transition moves
  // it instead of letting it jump.
  function ask(raw: string): void {
    const { data: text } = chatQuestionSchema.safeParse(raw);
    if (!text) return;
    const send = (): void => void chat.sendMessage({ text }, { body: settings });
    if (messages.length === 0) withViewTransition(send);
    else send();
  }

  return { ...chat, settings, setSettings, restart, ask };
}
