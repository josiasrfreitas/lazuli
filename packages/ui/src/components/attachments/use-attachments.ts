"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { refusalReason, type AttachmentFile, type AttachmentLimits } from "./model";

/** Stores one file. Rejects when it could not, and stops when the signal says so. */
export type AttachmentUpload = (
  file: File,
  transfer: { onProgress: (percent: number) => void; signal: AbortSignal },
) => Promise<{ id: string; url: string }>;

export type Attachments = {
  files: AttachmentFile[];
  add: (files: File[]) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
};

/** A preview lives in this tab only; the address of the server is left alone. */
const release = (url: string): void => {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
};

let serial = 0;
/** Unique while the page lives; it never reaches the server. */
function newId(): string {
  serial += 1;
  return `file-${Date.now()}-${serial}`;
}

function chosen(source: File, problem: string | null): AttachmentFile {
  return {
    id: newId(),
    name: source.name,
    size: source.size,
    type: source.type,
    url: problem ? "" : URL.createObjectURL(source),
    state: problem ? "refused" : "sending",
    source,
    ...(problem ? { problem } : {}),
  };
}

/**
 * Files being attached to something. Chosen, dropped and pasted files all come in by `add`, so the
 * limits are checked once and each file answers for itself. `initial` may bring back a draft: what
 * was still on its way starts over.
 */
export function useAttachments(
  initial: AttachmentFile[],
  { upload, limits }: { upload: AttachmentUpload; limits: AttachmentLimits },
): Attachments {
  const [files, setFiles] = useState(initial);
  const latest = useRef(initial);
  const transfers = useRef(new Map<string, AbortController>());
  const patch = useCallback((id: string, next: Partial<AttachmentFile>) => {
    setFiles((all) => all.map((file) => (file.id === id ? { ...file, ...next } : file)));
  }, []);
  const sendWith = useRef(upload);
  const send = useCallback(
    async (file: AttachmentFile): Promise<void> => {
      if (!file.source) return;
      const controller = new AbortController();
      const { signal } = controller;
      transfers.current.get(file.id)?.abort();
      transfers.current.set(file.id, controller);
      patch(file.id, { state: "sending", progress: 0 });
      try {
        const stored = await sendWith.current(file.source, {
          signal,
          onProgress: (progress) => {
            if (!signal.aborted) patch(file.id, { progress });
          },
        });
        if (signal.aborted) return;
        patch(file.id, { state: "ready", storedId: stored.id, url: stored.url });
        if (stored.url !== file.url) release(file.url);
      } catch {
        if (!signal.aborted) patch(file.id, { state: "failed" });
      }
    },
    [patch],
  );
  useEffect(() => {
    latest.current = files;
    sendWith.current = upload;
  });
  useEffect(() => {
    const running = transfers.current;
    for (const file of latest.current) if (file.state === "sending") void send(file);
    return () => {
      for (const transfer of running.values()) transfer.abort();
      running.clear();
    };
  }, [send]);
  return {
    files,
    add: (incoming) => {
      const room = limits.maxFiles - files.filter((file) => file.state !== "refused").length;
      let taken = 0;
      const next = incoming.map((source) => {
        const problem = refusalReason(source, limits);
        if (!problem) taken += 1;
        return chosen(source, problem ?? (taken > room ? `Até ${limits.maxFiles} anexos` : null));
      });
      setFiles((all) => [...all, ...next]);
      for (const file of next) if (file.state === "sending") void send(file);
    },
    retry: (id) => {
      const file = files.find((item) => item.id === id);
      if (file) void send(file);
    },
    remove: (id) => {
      transfers.current.get(id)?.abort();
      transfers.current.delete(id);
      const file = files.find((item) => item.id === id);
      if (file) release(file.url);
      setFiles((all) => all.filter((item) => item.id !== id));
    },
  };
}
