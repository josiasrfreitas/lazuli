"use client";

import { useLayoutEffect, useMemo, useState, type RefObject } from "react";

import type { Ruler } from "./table-fit";

/*
 * The room a table has, and a ruler for its text. Both come from the place the table is drawn in,
 * never from the window: the same answer may sit in half a column or beside an open panel.
 */

const REM = 16;

export type Room = {
  /** Pixels offered to the part, whatever it takes of them. */
  width: number;
  rem: number;
  ruler: Ruler;
};

/** Digits are drawn tabular, so every one counts as the widest. */
function tabular(text: string): string {
  return text.replaceAll(/\d/gu, "0");
}

function rulerFor(element: HTMLElement): Ruler | null {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  const { fontFamily, fontSize } = getComputedStyle(element);
  const known = new Map<string, number>();
  return (text, strong = false) => {
    const weight = strong ? "600" : "500";
    const key = `${weight}${text}`;
    const found = known.get(key);
    if (found !== undefined) return found;
    context.font = `${weight} ${fontSize} ${fontFamily}`;
    const width = Math.ceil(context.measureText(tabular(text)).width);
    known.set(key, width);
    return width;
  };
}

/** Null until the place is on screen, and wherever there is nothing to measure with. */
export function useRoom(place: RefObject<HTMLElement | null>): Room | null {
  const [width, setWidth] = useState(0);
  const [ruler, setRuler] = useState<{ measure: Ruler; rem: number } | null>(null);

  useLayoutEffect(() => {
    const element = place.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    let gone = false;
    const prepare = (): void => {
      const measure = rulerFor(element);
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || REM;
      if (!gone && measure) setRuler({ measure, rem });
    };
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    setWidth(element.clientWidth);
    prepare();
    observer.observe(element);
    // Measured again once the webfont is here: the fallback face is not as wide.
    if ("fonts" in document && document.fonts.status !== "loaded")
      void document.fonts.ready.then(prepare);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [place]);

  return useMemo(
    () => (ruler && width > 0 ? { width, rem: ruler.rem, ruler: ruler.measure } : null),
    [ruler, width],
  );
}
