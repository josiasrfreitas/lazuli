"use client";

import { useEffect, useRef, useState } from "react";

/*
 * Motion helpers of the catalog blocks and the pages built on them. A number glides to each new
 * value and counts up when it first appears; a chart draws in and glides between data. Neither
 * moves under reduced motion. The draw follows `apps/web/src/lib/use-draw-once.ts` on the chat
 * spike.
 */

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
/** A number's glide and a chart's first draw: the upper bound of the motion, about 600 ms. */
const VALUE_MS = 600;

export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia?.(REDUCED_MOTION).matches ?? true;
}

/** Cubic ease-out. */
const EASE_POWER = 3;

function easeOut(progress: number): number {
  return 1 - (1 - progress) ** EASE_POWER;
}

/** `target`, reached over {@link VALUE_MS} from the previous value (from 0 on the first render). */
export function useTweenedNumber(target: number): number {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? target : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (prefersReducedMotion()) {
      from.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const step = (now: number): void => {
      // The frame's timestamp can precede `start`, which would overshoot backwards.
      const progress = Math.min(Math.max((now - start) / VALUE_MS, 0), 1);
      const value = origin + (target - origin) * easeOut(progress);
      from.current = value;
      setShown(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/**
 * Whether charts animate: their first draw and every change of data (a new period, a new module)
 * glide; under reduced motion they appear and change in one step.
 */
export function useChartMotion(): boolean {
  const [animate] = useState(() => !prefersReducedMotion());
  return animate;
}

/** Recharts props for a series: drawn in over {@link VALUE_MS} when `animate`, static otherwise. */
export function drawIn(animate: boolean): {
  isAnimationActive: boolean;
  animationBegin: number;
  animationDuration: number;
  animationEasing: "ease-out";
} {
  return {
    isAnimationActive: animate,
    animationBegin: 0,
    animationDuration: VALUE_MS,
    animationEasing: "ease-out",
  };
}
