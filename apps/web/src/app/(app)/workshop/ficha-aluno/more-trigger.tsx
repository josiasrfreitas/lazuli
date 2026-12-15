"use client";
import type { ReactElement, RefObject } from "react";
import { ChevronLeft, Ellipsis } from "lucide-react";
import rail from "~/components/record-tabs-rail.module.css";
import styles from "./ficha.module.css";

export const MORE_TRIGGER_ID = "student-more-options";

export function MoreTriggerContent(): ReactElement {
  return (
    <>
      <Ellipsis aria-hidden="true" />
      <span className={rail.railLabel}>Mais opções</span>
      <ChevronLeft aria-hidden="true" className={styles.moreChevron} />
    </>
  );
}

/**
 * Anchors a floating surface to where the rail's edge rests once expanded. Following the live
 * edge would drag the surface along while the rail is still widening.
 */
export function restingRailAnchor(railRef: RefObject<HTMLElement | null>): () => {
  contextElement: Element | undefined;
  getBoundingClientRect: () => DOMRect;
} {
  return () => ({
    contextElement: railRef.current ?? undefined,
    getBoundingClientRect: () => {
      const element = railRef.current;
      const trigger = document.querySelector(`#${MORE_TRIGGER_ID}`);
      if (!element || !trigger) return new DOMRect();
      const bounds = element.getBoundingClientRect();
      const row = trigger.getBoundingClientRect();
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const width = Number.parseFloat(
        getComputedStyle(element).getPropertyValue("--rail-open-width"),
      );
      return new DOMRect(bounds.right - width * rem, row.top, width * rem, row.height);
    },
  });
}
