"use client";
import { createContext, useCallback, useContext, useEffect, useRef, type RefObject } from "react";

/**
 * Closing a group must collapse toward its own header. When the outer list is scrolled far
 * down, shrinking content would clamp `scrollTop` and slide everything above downward. A spacer
 * after the list reserves the height being removed, so nothing above moves; it then shrinks only
 * as the reader scrolls back up, never causing a jump.
 */
export type CloseAnchored = (group: HTMLElement, collapse: () => void) => void;

export const CloseAnchorContext = createContext<CloseAnchored>((_group, collapse) => collapse());

export function useCloseAnchored(): CloseAnchored {
  return useContext(CloseAnchorContext);
}

const COLLAPSE_FALLBACK_MS = 1000;

/** The element that actually scrolls: the panel on wide screens, else its nearest scrolling ancestor. */
function scrollerOf(panel: HTMLElement): HTMLElement {
  let element: HTMLElement | null = panel;
  while (element) {
    if (/auto|scroll/u.test(getComputedStyle(element).overflowY)) return element;
    element = element.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

export function useAnchoredClose(
  panel: RefObject<HTMLElement | null>,
  spacer: RefObject<HTMLElement | null>,
): CloseAnchored {
  const reserved = useRef(0);
  const setReserve = useCallback(
    (height: number) => {
      reserved.current = Math.max(0, height);
      spacer.current?.style.setProperty("height", `${reserved.current}px`);
    },
    [spacer],
  );
  // Release the reserve only as far as the current scroll position no longer needs it.
  const collapsing = useRef(false);
  const trim = useCallback(() => {
    const element = panel.current;
    if (!element || reserved.current === 0 || collapsing.current) return;
    const scroller = scrollerOf(element);
    const content = scroller.scrollHeight - reserved.current;
    setReserve(Math.min(reserved.current, scroller.scrollTop + scroller.clientHeight - content));
  }, [panel, setReserve]);
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    // The scroller changes with the layout (panel on wide screens, page on narrow ones).
    const scroller = scrollerOf(element);
    const target: HTMLElement | Window =
      scroller === document.scrollingElement ? globalThis.window : scroller;
    target.addEventListener("scroll", trim, { passive: true });
    return () => target.removeEventListener("scroll", trim);
  }, [panel, trim]);
  return useCallback<CloseAnchored>(
    (group, collapse) => {
      const element = panel.current;
      if (!element) {
        collapse();
        return;
      }
      const scroller = scrollerOf(element);
      // A stuck header belongs to a group that starts above the fold: bring that start to the
      // top first, which leaves the header exactly where it is on screen.
      const header = group.firstElementChild ?? group;
      const offset = group.getBoundingClientRect().top - header.getBoundingClientRect().top;
      if (offset < 0) scroller.scrollTop += offset;
      // Reserve the whole open height; the header also loses its summary line and margins.
      setReserve(reserved.current + group.getBoundingClientRect().height);
      collapsing.current = true;
      collapse();
      // Trim once the collapse is over: at the end of its height transition, instantly with
      // reduced motion, or after a fallback if no transition runs.
      const body = group.querySelector<HTMLElement>("[data-reveal]");
      let settled = false;
      const settle = (event?: TransitionEvent): void => {
        if (
          settled ||
          (event && (event.target !== body || event.propertyName !== "grid-template-rows"))
        )
          return;
        settled = true;
        body?.removeEventListener("transitionend", settle);
        collapsing.current = false;
        trim();
      };
      const reduced = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced || !body) {
        requestAnimationFrame(() => settle());
        return;
      }
      body.addEventListener("transitionend", settle);
      globalThis.setTimeout(() => settle(), COLLAPSE_FALLBACK_MS);
    },
    [panel, setReserve, trim],
  );
}
