"use client";

import type { ResultRequest, ResultWindow } from "@lazuli/api";
import { createContext, useContext, useEffect, useState } from "react";

import { ExpiredConversation, type AssistantEngine } from "./engine";

/** The engine and the conversation whose results the parts read, and the way to begin another. */
export const AssistantSource = createContext<{
  engine: AssistantEngine;
  conversation: string;
  restart: () => void;
} | null>(null);

type WindowRequest = Omit<ResultRequest, "conversation">;

/** Only a plain failure is worth asking again. */
export type ReadFailure = "failed" | "expired";

export type ResultState = {
  /** The last window that arrived; it stays on screen while another page loads. */
  window: ResultWindow | null;
  /** What that window answers, which is not yet what was last asked while `loading`. */
  shown: WindowRequest | null;
  loading: boolean;
  failure: ReadFailure | null;
  retry: () => void;
};

/** A window, and the ones after it until `upTo` rows or the end: the server caps each read. */
export async function readWindows(
  read: (request: WindowRequest) => Promise<ResultWindow>,
  { request, upTo }: { request: WindowRequest; upTo: number },
): Promise<ResultWindow> {
  const first = await read(request);
  const rows = [...first.rows];
  const wanted = Math.min(first.total - request.offset, upTo);
  while (rows.length < wanted) {
    const next = await read({ ...request, offset: request.offset + rows.length });
    if (next.rows.length === 0) break;
    rows.push(...next.rows);
  }
  return { ...first, rows };
}

/**
 * Reads one window of a result and reads again when the request changes. `upTo` asks for more rows
 * than one window holds.
 */
export function useResult(request: WindowRequest, upTo = request.limit): ResultState {
  // Apart, so that only another conversation reads again, never a new `restart`.
  const { engine, conversation } = useContext(AssistantSource) ?? {};
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    key: string;
    window: ResultWindow | null;
    shown: WindowRequest | null;
    failure: ReadFailure | null;
  }>({ key: "", window: null, shown: null, failure: null });
  // The request is rebuilt on every render; its text says whether it changed.
  const wanted = JSON.stringify(request);
  const key = `${wanted}#${String(attempt)}`;

  useEffect(() => {
    if (!engine || !conversation) return;
    const controller = new AbortController();
    const asked = JSON.parse(wanted) as WindowRequest;
    readWindows((one) => engine.read({ ...one, conversation }, controller.signal), {
      request: asked,
      upTo,
    })
      .then((window) => {
        if (!controller.signal.aborted) setSettled({ key, window, shown: asked, failure: null });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setSettled((current) => ({
            ...current,
            key,
            failure: error instanceof ExpiredConversation ? "expired" : "failed",
          }));
      });
    return () => controller.abort();
  }, [key, engine, conversation, wanted, upTo]);

  const loading = settled.key !== key;
  return {
    window: settled.window,
    shown: settled.shown,
    loading,
    failure: loading ? null : settled.failure,
    retry: () => setAttempt((current) => current + 1),
  };
}
