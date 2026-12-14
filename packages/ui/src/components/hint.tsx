"use client";

import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { Info } from "lucide-react";

import copyPt from "../i18n/pt.json";
import { cn } from "../lib/utils";
import { Button } from "./button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "./popover";

const STORAGE_KEY = "lazuli-hints-seen";
const listeners = new Set<() => void>();

function readStore(): string {
  try {
    return globalThis.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function seenIds(raw: string): string[] {
  try {
    const value = JSON.parse(raw) as string | number | boolean | object | null;
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab dismissing the same hint quiets it here too.
  const onStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) listener();
  };
  globalThis.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener("storage", onStorage);
  };
}

/** Records that this person has read the hint, so it stops calling for attention. */
export function markHintSeen(id: string): void {
  const ids = seenIds(readStore());
  if (ids.includes(id)) return;
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids, id]));
  } catch {
    // Without storage the hint simply stays new; it never blocks the page.
  }
  for (const listener of listeners) listener();
}

/** Whether the hint was read. On the server it counts as read, so nothing pulses before hydration. */
export function useHintSeen(id: string): boolean {
  const raw = useSyncExternalStore(subscribe, readStore, () => null);
  return raw === null || seenIds(raw).includes(id);
}

export type HintProps = {
  /** Stable id stored once the person reads it, such as `leads.pending-allocation`. */
  id: string;
  title: string;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
};

/**
 * A discreet onboarding hint beside a control whose consequence is not obvious.
 * New: a small pulsing dot. Once opened and closed, it stays as a quiet info icon
 * that can be reread. Use sparingly: one hint per decision, never on routine actions.
 */
export function Hint({
  id,
  title,
  children,
  side = "top",
  align = "center",
  className,
}: HintProps): ReactElement {
  const seen = useHintSeen(id);
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) markHintSeen(id);
      }}
    >
      <PopoverTrigger
        className={cn("lz-hint", className)}
        data-state={seen ? "seen" : "new"}
        aria-label={`${copyPt.hintAbout} ${title}`}
      >
        <Info aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent side={side} align={align} size="md" className="lz-hint-panel">
        <PopoverTitle className="lz-hint-title">{title}</PopoverTitle>
        <PopoverDescription render={<div />} className="lz-hint-body">
          {children}
        </PopoverDescription>
        <PopoverClose render={<Button size="sm" variant="secondary" />}>
          {copyPt.gotIt}
        </PopoverClose>
      </PopoverContent>
    </Popover>
  );
}
