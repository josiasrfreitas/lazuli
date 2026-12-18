import { useLayoutEffect, useRef, type RefObject } from "react";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";
const MOVE_MS = 280;

const isStill = (): boolean =>
  globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;

function framesFor(before: DOMRect | undefined, place: DOMRect): Keyframe[] | null {
  if (!before)
    return [
      { opacity: 0, transform: "scale(0.96)" },
      { opacity: 1, transform: "none" },
    ];
  if (before.x === place.x && before.y === place.y) return null;
  const shift = `translate(${before.x - place.x}px, ${before.y - place.y}px)`;
  return [{ transform: shift }, { transform: "none" }];
}

/** Children marked `data-flip` glide to their new place; new ones fade in. */
export function useReorder(list: RefObject<HTMLElement | null>, signature: string): void {
  const places = useRef<Map<string, DOMRect> | null>(null);
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    const next = new Map<string, DOMRect>();
    const previous = places.current;
    const still = isStill();
    for (const item of root.querySelectorAll<HTMLElement>("[data-flip]")) {
      const id = item.dataset.flip ?? "";
      const box = item.getBoundingClientRect();
      const place = new DOMRect(box.x - origin.x, box.y - origin.y, box.width, box.height);
      next.set(id, place);
      if (!previous || still || box.top > globalThis.innerHeight) continue;
      const frames = framesFor(previous.get(id), place);
      if (frames) item.animate(frames, { duration: MOVE_MS, easing: EASE });
    }
    places.current = next;
  }, [list, signature]);
}
