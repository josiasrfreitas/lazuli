"use client";

import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

/*
 * Reading what a cell had no room for. One tooltip serves the whole table, and the keyboard stops
 * in it once: from there the arrows walk the shortened cells, so a long list is not a hundred Tabs.
 */

const HOVER_MS = 250;
const CUT = "[data-cut]";

export type CutText = { element: HTMLElement; text: string };

function cutAt(target: EventTarget): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(CUT) : null;
}

function reading(element: HTMLElement): CutText {
  return { element, text: element.textContent ?? "" };
}

/** The shortened cell an arrow leads to: along the row, or the same column of another row. */
function neighbour(
  table: HTMLElement,
  { from, key }: { from: HTMLElement; key: string },
): HTMLElement | undefined {
  const cells = [...table.querySelectorAll<HTMLElement>(CUT)];
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  const path = vertical
    ? cells.filter((cell) => cell.dataset.column === from.dataset.column)
    : cells;
  const step = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
  return path[path.indexOf(from) + step];
}

export type CutReading = {
  cut: CutText | null;
  /** The shortened cell that Tab stops at. */
  stop: string | null;
  handlers: {
    onPointerOver: (event: PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
};

export function useCutReading(): CutReading {
  const [cut, setCut] = useState<CutText | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function close(): void {
    clearTimeout(timer.current);
    setCut(null);
  }

  return {
    cut,
    stop,
    handlers: {
      onPointerOver: (event) => {
        const element = cutAt(event.target);
        if (element && element === cut?.element) return;
        close();
        if (element) timer.current = setTimeout(() => setCut(reading(element)), HOVER_MS);
      },
      onPointerLeave: close,
      onFocus: (event) => {
        const element = cutAt(event.target);
        if (!element) return;
        clearTimeout(timer.current);
        setStop(element.dataset.cut ?? null);
        setCut(reading(element));
      },
      onBlur: close,
      onKeyDown: (event) => {
        const from = cutAt(event.target);
        if (!from) return;
        if (event.key === "Escape") close();
        if (!event.key.startsWith("Arrow")) return;
        event.preventDefault();
        neighbour(event.currentTarget, { from, key: event.key })?.focus();
      },
    },
  };
}
