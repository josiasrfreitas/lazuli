"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { DOCUMENT_TITLES, scenarioDraft, type Scenario } from "./fixtures";
import {
  issuesOf,
  type Direction,
  type DocumentId,
  type Draft,
  type Screen,
  type Step,
  STEPS,
} from "./model";

const UPLOAD_MS = 900;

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
  send: (id: DocumentId) => void;
  discardDocument: (id: DocumentId) => void;
  load: (scenario: Scenario) => void;
};

export function useDraft(initial: Scenario): DraftController {
  const [draft, setDraft] = useState(() => scenarioDraft(initial));
  const [attempted, setAttempted] = useState<readonly Step[]>(initial === "erros" ? STEPS : []);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);

  const change = useCallback<Change>((patch) => {
    setDraft((current) => ({
      ...current,
      ...(typeof patch === "function" ? patch(current) : patch),
    }));
  }, []);

  const load = useCallback((scenario: Scenario): void => {
    setDraft(scenarioDraft(scenario));
    setAttempted(scenario === "erros" ? STEPS : []);
  }, []);

  const issues = issuesOf(draft);
  return {
    draft,
    change,
    error: (field) =>
      issues.find((issue) => issue.field === field && attempted.includes(issue.step))?.message,
    attempt: (steps) => {
      setAttempted((current) => [...new Set([...current, ...steps])]);
      return !issues.some((issue) => steps.includes(issue.step));
    },
    send: (id) => {
      change(({ documents }) => ({ documents: { ...documents, [id]: { status: "sending" } } }));
      timers.current.push(
        window.setTimeout(() => {
          change(({ documents }) => ({
            documents: {
              ...documents,
              [id]: { status: "sent", file: DOCUMENT_TITLES[id].file },
            },
          }));
        }, UPLOAD_MS),
      );
    },
    discardDocument: (id) =>
      change(({ documents }) => ({ documents: { ...documents, [id]: { status: "missing" } } })),
    load,
  };
}

/** What a direction receives from the workshop: the draft plus where the person is. */
export type DirectionProps = {
  direction: Direction;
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
