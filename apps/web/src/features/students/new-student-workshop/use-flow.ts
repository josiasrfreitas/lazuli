"use client";

import { useEffect, useRef, useState } from "react";

import { issuesOf, STEPS } from "./model";
import type { DirectionProps } from "./use-draft";

const RELEVANT_NAME = 3;

export type Flow = {
  /** The last move went backwards, so the step arrives from the other side. */
  back: boolean;
  leaving: boolean;
  last: boolean;
  nextLabel: string;
  blocked: boolean;
  next: () => void;
  previous: (() => void) | undefined;
  go: (index: number) => void;
  close: () => void;
  stay: () => void;
  leave: () => void;
  saveWithoutContract: (() => void) | undefined;
};

function focusFirstInvalid(): void {
  window.requestAnimationFrame(() => {
    const field = document.querySelector<HTMLElement>(
      "[data-new-student] [data-current='true'] [aria-invalid='true']",
    );
    field?.focus();
    field?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

/** Walking through the screens: validation, going back and leaving, equal in the three directions. */
export function useFlow({
  controller,
  screens,
  index,
  onIndex,
  onFinish,
  onClose,
}: DirectionProps): Flow {
  const [leaving, setLeaving] = useState(false);
  const [back, setBack] = useState(false);
  const { draft } = controller;
  const last = index === screens.length - 1;
  const screen = screens[index];
  const following = screens[index + 1];
  const go = (target: number): void => {
    setBack(target < index);
    onIndex(target);
  };
  const finish = (): void => {
    if (controller.attempt(STEPS)) {
      onFinish();
      return;
    }
    const broken = issuesOf(draft)[0];
    const target = screens.findIndex((item) => broken && item.steps.includes(broken.step));
    if (target >= 0) go(target);
    focusFirstInvalid();
  };
  return {
    back,
    leaving,
    last,
    blocked: last && draft.placement !== null,
    nextLabel: following ? `Ir para ${following.label.toLowerCase()}` : "Concluir cadastro",
    next: () => {
      if (last) finish();
      else if (controller.attempt(screen?.steps ?? [])) go(index + 1);
      else focusFirstInvalid();
    },
    previous: index > 0 ? () => go(index - 1) : undefined,
    go,
    close: () => {
      if (draft.student.name.trim().length >= RELEVANT_NAME) setLeaving(true);
      else onClose();
    },
    stay: () => setLeaving(false),
    leave: () => {
      setLeaving(false);
      onClose();
    },
    saveWithoutContract: screen?.steps.some((step) => step === "contrato" || step === "material")
      ? onFinish
      : undefined,
  };
}

/** First thing to fill in the open screen, or its main action when there is nothing to fill. */
export function firstField(): HTMLElement | null {
  const root = document.querySelector("[data-new-student] [data-current='true']");
  return (
    root?.querySelector<HTMLElement>("input:not([aria-hidden='true'], [tabindex='-1'])") ??
    root?.querySelector<HTMLElement>("[role='combobox']") ??
    document.querySelector<HTMLElement>("[data-new-student] [data-primary]:not(:disabled)") ??
    document.querySelector<HTMLElement>("[data-new-student] footer button")
  );
}

/** Focus goes to the first field of the screen the person just opened. */
export function useStepFocus(index: number): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    firstField()?.focus({ preventScroll: true });
  }, [index]);
}
