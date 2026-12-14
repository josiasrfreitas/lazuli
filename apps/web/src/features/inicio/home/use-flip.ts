"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

import { prefersReducedMotion } from "../../catalog-blocks/use-motion";

/*
 * Reorder motion: when the children of `container` (marked `data-flip-key`) change places, each
 * glides from where it was to where it is (FLIP: first, last, invert, play), by transform only.
 * Under reduced motion they move in one step.
 */

const DURATION_MS = 280;
const EASING = "cubic-bezier(0.2, 0, 0, 1)";

function flipKey(item: HTMLElement): string {
  return item.dataset.flipKey ?? "";
}

/** Glides each item from its previous place to its current one. */
function play(
  items: readonly HTMLElement[],
  places: { previous: Map<string, DOMRect>; next: Map<string, DOMRect> },
): void {
  for (const item of items) {
    const before = places.previous.get(flipKey(item));
    const after = places.next.get(flipKey(item));
    if (!before || !after) continue;
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (dx === 0 && dy === 0) continue;
    item.animate?.(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
      { duration: DURATION_MS, easing: EASING },
    );
  }
}

export function useFlip(container: RefObject<HTMLElement | null>, order: string): void {
  const positions = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-flip-key]")];
    const previous = positions.current;
    const next = new Map<string, DOMRect>();
    for (const item of items) next.set(flipKey(item), item.getBoundingClientRect());
    positions.current = next;
    if (previous.size === 0 || prefersReducedMotion()) return;
    play(items, { previous, next });
  }, [container, order]);
}
