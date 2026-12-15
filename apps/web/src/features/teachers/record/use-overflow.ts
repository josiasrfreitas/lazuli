"use client";
import { useEffect, useState, type RefObject } from "react";

type Overflow = { before: boolean; after: boolean };
const NONE: Overflow = { before: false, after: false };
/** Subpixel widths never reach the exact end. */
const SLACK = 2;

/** Whether a scrolling list hides something on either side, so its edge can say so. */
export function useOverflow(list: RefObject<HTMLElement | null>, axis: "x" | "y"): Overflow {
  const [overflow, setOverflow] = useState(NONE);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const measure = (): void => {
      const [from, size, full] =
        axis === "x"
          ? [element.scrollLeft, element.clientWidth, element.scrollWidth]
          : [element.scrollTop, element.clientHeight, element.scrollHeight];
      const next = { before: from > SLACK, after: from + size < full - SLACK };
      setOverflow((current) =>
        current.before === next.before && current.after === next.after ? current : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [axis, list]);
  return overflow;
}
