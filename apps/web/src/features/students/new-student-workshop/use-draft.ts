"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { DOCUMENT_FILES, scenarioDraft, type Scenario } from "./fixtures";
import {
  issuesOf,
  missingDocuments,
  type Draft,
  type Phone,
  type PhoneStatus,
  type Screen,
  type Step,
  STEPS,
} from "./model";

const UPLOAD_MS = 900;
const CODE_MS = 1100;

export type Change = (patch: Partial<Draft> | ((draft: Draft) => Partial<Draft>)) => void;

/** What every section of the form receives. */
export type SectionProps = {
  draft: Draft;
  change: Change;
  /** Message of a field, once its step was submitted. */
  error: (field: string) => string | undefined;
};

export type DraftController = SectionProps & {
  attempt: (steps: readonly Step[]) => boolean;
  /** How many times someone tried to move on; a folded group with a problem opens on it. */
  attempts: number;
  send: (id: string) => void;
  discardDocument: (id: string) => void;
  /** Creates a named attachment, still without a file. */
  addExtra: (title: string) => string;
  phone: Phone | null;
  /** Prepares a code for the whole list, or for one attachment. */
  openPhone: (target: string | null) => void;
  closePhone: () => void;
  /** What the phone or the server would do; only the workshop calls it. */
  simulatePhone: (status: PhoneStatus) => void;
  load: (scenario: Scenario) => void;
};

export function useDraft(initial: Scenario): DraftController {
  const [draft, setDraft] = useState(() => scenarioDraft(initial));
  const [attempted, setAttempted] = useState<readonly Step[]>(initial === "erros" ? STEPS : []);
  const [attempts, setAttempts] = useState(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);

  const change = useCallback<Change>((patch) => {
    setDraft((current) => ({
      ...current,
      ...(typeof patch === "function" ? patch(current) : patch),
    }));
  }, []);

  const [phone, setPhone] = useState<Phone | null>(null);
  const extraCount = useRef(0);
  const later = (run: () => void, delay: number): void => {
    timers.current.push(window.setTimeout(run, delay));
  };
  const arrive = (id: string): void =>
    change(({ documents }) => ({
      documents: {
        ...documents,
        [id]: { status: "sent", file: DOCUMENT_FILES[id] ?? "anexo.pdf" },
      },
    }));

  const load = useCallback((scenario: Scenario): void => {
    setPhone(null);
    setDraft(scenarioDraft(scenario));
    setAttempted(scenario === "erros" ? STEPS : []);
  }, []);

  const issues = issuesOf(draft);
  return {
    draft,
    change,
    error: (field) =>
      issues.find((issue) => issue.field === field && attempted.includes(issue.step))?.message,
    attempts,
    attempt: (steps) => {
      setAttempts((current) => current + 1);
      setAttempted((current) => [...new Set([...current, ...steps])]);
      return !issues.some((issue) => steps.includes(issue.step));
    },
    send: (id) => {
      change(({ documents }) => ({ documents: { ...documents, [id]: { status: "sending" } } }));
      later(() => arrive(id), UPLOAD_MS);
    },
    discardDocument: (id) =>
      change(({ documents, extras }) => ({
        documents: { ...documents, [id]: { status: "missing" } },
        extras: extras.filter((extra) => extra.id !== id),
      })),
    addExtra: (title) => {
      extraCount.current += 1;
      const id = `extra-novo-${extraCount.current}`;
      change(({ extras }) => ({ extras: [...extras, { id, title }] }));
      return id;
    },
    phone,
    openPhone: (target) => {
      setPhone({ status: "generating", target, received: [] });
      later(
        () =>
          setPhone((current) =>
            current?.status === "generating" ? { ...current, status: "waiting" } : current,
          ),
        CODE_MS,
      );
    },
    closePhone: () => setPhone(null),
    simulatePhone: (status) => {
      const target = phone?.target ?? missingDocuments(draft)[0] ?? "photo";
      if (status === "received") arrive(target);
      setPhone((current) => ({
        status,
        target: current?.target ?? null,
        received:
          status === "received"
            ? [...new Set([...(current?.received ?? []), target])]
            : (current?.received ?? []),
      }));
    },
    load,
  };
}

/** What the modal receives from the workshop: the draft plus where the person is. */
export type DirectionProps = {
  controller: DraftController;
  screens: readonly Screen[];
  index: number;
  onIndex: (index: number) => void;
  finished: boolean;
  onFinish: () => void;
  onClose: () => void;
  /** The footer is asking whether to discard; Esc, X and Cancelar all end up here. */
  leaving: boolean;
  onLeave: () => void;
  onStay: () => void;
};
