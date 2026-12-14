"use client";

import { useEffect, useState } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
/** A chart's first draw: about 600 ms, the upper bound of the chat's motion. */
export const CHART_DRAW_MS = 600;

function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;
}

/**
 * True only for the first draw of a chart that arrived live, while its answer streams. Decided
 * when the chart mounts, so a re-render, a restored conversation or a chart remounted while
 * scrolling never draws again; turned off once the draw is over, and never under reduced motion.
 */
export function useDrawOnce(live: boolean): boolean {
  const [drawing, setDrawing] = useState(() => live && !prefersReducedMotion());
  useEffect(() => {
    if (!drawing) return;
    const timeout = globalThis.setTimeout(() => setDrawing(false), CHART_DRAW_MS);
    return () => globalThis.clearTimeout(timeout);
  }, [drawing]);
  return drawing;
}

/** Recharts props for a series: drawn in over `CHART_DRAW_MS` when `animate`, static otherwise. */
export function drawIn(animate: boolean): {
  isAnimationActive: boolean;
  animationBegin: number;
  animationDuration: number;
  animationEasing: "ease-out";
} {
  return {
    isAnimationActive: animate,
    animationBegin: 0,
    animationDuration: CHART_DRAW_MS,
    animationEasing: "ease-out",
  };
}
