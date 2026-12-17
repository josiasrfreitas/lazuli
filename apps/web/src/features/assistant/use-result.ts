"use client";

import type { ResultRequest, ResultWindow } from "@lazuli/api";
import { createContext, useContext, useEffect, useState } from "react";

import type { AssistantEngine } from "./engine";

/** The engine and the conversation whose results the parts read. */
export const AssistantSource = createContext<{
  engine: AssistantEngine;
  conversation: string;
} | null>(null);

type WindowRequest = Omit<ResultRequest, "conversation">;

export type ResultState = {
  /** The last window that arrived; it stays on screen while another page loads. */
  window: ResultWindow | null;
  /** What that window answers, which is not yet what was last asked while `loading`. */
  shown: WindowRequest | null;
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

/** Reads one window of a result and reads again when the request changes. */
export function useResult(request: WindowRequest): ResultState {
  const source = useContext(AssistantSource);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    key: string;
    window: ResultWindow | null;
    shown: WindowRequest | null;
    failed: boolean;
  }>({ key: "", window: null, shown: null, failed: false });
  // The request is rebuilt on every render; its text says whether it changed.
  const wanted = JSON.stringify(request);
  const key = `${wanted}#${String(attempt)}`;

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    const asked = JSON.parse(wanted) as WindowRequest;
    source.engine
      .read({ ...asked, conversation: source.conversation }, controller.signal)
      .then((window) => {
        if (!controller.signal.aborted) setSettled({ key, window, shown: asked, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSettled((current) => ({ ...current, key, failed: true }));
      });
    return () => controller.abort();
  }, [key, source, wanted]);

  const loading = settled.key !== key;
  return {
    window: settled.window,
    shown: settled.shown,
    loading,
    failed: !loading && settled.failed,
    retry: () => setAttempt((current) => current + 1),
  };
}
