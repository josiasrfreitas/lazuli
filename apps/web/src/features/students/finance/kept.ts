"use client";
import { useEffect, useRef, useState } from "react";
import { sameFacts } from "@lazuli/domain/student-ledger";
import { forgetTyped, keepTyped, openTyped, typedDraft, type TypedValue } from "~/lib/typed-drafts";

type Visit = { on: string; method: string | null };
let visit: (Visit & { studentId: string }) | null = null;
/** Who pays several charges at once does it on one day and in one way. */
export function rememberVisit(studentId: string, last: Visit): void {
  visit = { ...last, studentId };
}
export function lastOfVisit(studentId: string): Visit | null {
  return visit?.studentId === studentId ? visit : null;
}
export function forgetVisit(): void {
  visit = null;
}

/** The new charge being written. */
export const ADD_KEY = "add";
/** What was typed to change a charge. */
export const editKey = (chargeId: string): string => `edit:${chargeId}`;
/** Why the money of a charge went back, and what became of it. */
export const refundKey = (chargeId: string): string => `refund:${chargeId}`;
/** How much of it went back, when it was only a part. */
export const refundPartKey = (chargeId: string): string => `refund-part:${chargeId}`;
export const receiptKey = (chargeId: string): string => `receive:${chargeId}`;

/**
 * The state of a form, still there when the person comes back to it: after opening something else,
 * another student, or the page again. `seen` is what it was filled over; a change in it is told.
 */
export function useKept<T extends Record<string, TypedValue>>(
  {
    owner,
    key,
    seen,
    inMemory = false,
    isOpen = true,
  }: {
    owner: string;
    key: string;
    seen: TypedValue;
    /** Only while the page is open, never written in the browser. */
    inMemory?: boolean;
    /** Its fields are on the screen; closed, what was typed waits and nothing is asked. */
    isOpen?: boolean;
  },
  first: T,
): {
  value: T;
  set: (patch: Partial<T> | ((now: T) => Partial<T>)) => void;
  /** Typed before, and not saved. */
  resumed: boolean;
  /** What it was filled over is not the same anymore. */
  changed: boolean;
  restart: () => void;
  forget: () => void;
} {
  const [value, setValue] = useState<T>(() => ({ ...first, ...typedDraft(owner, key)?.value }));
  const [resumed, setResumed] = useState(() => typedDraft(owner, key) !== null);
  useEffect(() => (isOpen ? openTyped(owner, key) : undefined), [owner, key, isOpen]);
  const latest = useRef(value);
  const write = (next: T): void => {
    latest.current = next;
    setValue(next);
  };
  const draft = typedDraft(owner, key);
  const forget = (): void => forgetTyped(owner, key);
  return {
    value,
    set: (patch) => {
      const now = latest.current;
      write({ ...now, ...(typeof patch === "function" ? patch(now) : patch) });
      // Back to how it opened, there is nothing typed to keep.
      if (sameFacts(latest.current, first)) {
        forget();
        return;
      }
      const since = typedDraft(owner, key)?.seen ?? seen;
      keepTyped(
        { owner, key },
        { seen: since, value: { ...latest.current }, ...(inMemory && { inMemory }) },
      );
    },
    resumed,
    changed: draft !== null && !sameFacts(draft.seen, seen),
    restart: () => {
      forget();
      setResumed(false);
      write(first);
    },
    forget,
  };
}
