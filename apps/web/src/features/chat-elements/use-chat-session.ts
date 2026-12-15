"use client";

import { chatQuestionSchema } from "@lazuli/validators";

import { useChat } from "@ai-sdk/react";
import type { ChatModelId, ChatUIMessage, ChatViewAsProfile } from "@lazuli/api";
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

/** Laboratory controls sent as headers. */
export type LabSettings = {
  modelId: ChatModelId;
  simulateToolFailure: boolean;
  /** Simulated profile; the server honours it only for a SYSTEM_ADMIN and only to reduce access. */
  viewAs: ChatViewAsProfile;
};

type ChatSession = ReturnType<typeof useChat<ChatUIMessage>> & {
  settings: LabSettings;
  setSettings: (settings: LabSettings) => void;
  /** Sends a question with the request body; the first one moves the composer by a view transition. */
  ask: (text: string) => void;
  /** Stops any answer and empties the conversation, here and in the tab's storage. */
  restart: (viewAs?: ChatViewAsProfile) => void;
};

function noop(): void {}
function subscribeToNothing(): () => void {
  return noop;
}
// The server has no layout to wait for; React would warn about the effect there.
const useBeforePaint = globalThis.window === undefined ? useEffect : useLayoutEffect;

/**
 * The conversation of this tab: restored from `sessionStorage` on mount (or, on a page drawn by the
 * server, right after hydration and before the browser paints again), stored again whenever it is not streaming, and emptied by "Nova
 * conversa" or a change of the simulated profile.
 *
 * The server creates a session on the first question and names it in the answer's metadata; the
 * stored messages carry that id, so a reload continues the same session and an emptied
 * conversation (new conversation, another simulated profile, sign-out) starts a new one. The server reads context from the stored session.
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
  const [selection, setSettings] = useState<
    Omit<LabSettings, "modelId"> & { modelId: ChatModelId | null }
  >({
    modelId: null,
    simulateToolFailure: false,
    viewAs: restored?.viewAs ?? "dev",
  });
  const chosen = models.find((model) => model.id === selection.modelId && !model.unavailable);
  const settings: LabSettings = { ...selection, modelId: chosen?.id ?? defaultModelId };
  const chat = useChat<ChatUIMessage>({
    transport,
    messages: restored?.messages ?? [],
    // The usage row is finalized when the answer ends, so the usage queries are read again then;
    // a refusal may also mean a limit was reached meanwhile.
    onFinish: () => void utils.chat.invalidate(),
    onError: () => void utils.chat.invalidate(),
  });

  // Written between answers, not on every streamed chunk: a reload mid-answer keeps the question.
  const { messages, setMessages, status } = chat;
  useBeforePaint(() => {
    if (!pendingRestore.current) return;
    pendingRestore.current = false;
    const stored = readSession(personId);
    if (!stored) return;
    setSettings((current) => ({ ...current, viewAs: stored.viewAs }));
    setMessages(stored.messages);
  }, [personId, setMessages]);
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
