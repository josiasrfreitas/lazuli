"use client";
import { useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { Badge, type BadgeVariant } from "@lazuli/ui";
import type { UrgencyTier } from "~/lib/pending-urgency";
import styles from "./home-pending.module.css";

const TIER_BADGE: Record<UrgencyTier, BadgeVariant> = {
  critical: "destructive",
  attention: "warning",
  info: "info",
  calm: "neutral",
};
/** Travel speed of an overflowing strip, and the rest at each end. */
const PIXELS_PER_SECOND = 30;
const END_PAUSE_MS = 1200;
const MS_PER_SECOND = 1000;
/** Room kept for the "+N" chip when motion is reduced. */
const MORE_CHIP_PX = 36;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * Compact chips at the end of a case line, tinted by the case's tier. When they don't fit, the
 * strip travels to its end and back (pausing at each end and while the row is hovered or
 * focused). With reduced motion it shows what fits plus "+N". The row's accessible name always
 * carries the full list, so the chips themselves are hidden from assistive technology.
 */
export function PendingChips({
  labels,
  tone,
}: {
  labels: string[];
  tone: UrgencyTier;
}): ReactElement {
  const clip = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [visible, setVisible] = useState(labels.length);
  const hidden = labels.length - visible;
  // Rows rebuild their label arrays on every render; restart only when the list itself changes.
  const signature = labels.join("|");
  useLayoutEffect(() => {
    const box = clip.current;
    const strip = track.current;
    if (!box || !strip) return;
    const reduced = globalThis.matchMedia(REDUCED_MOTION).matches;
    let animation: Animation | null = null;
    const measure = (): void => {
      animation?.cancel();
      animation = null;
      const distance = strip.scrollWidth - box.clientWidth;
      setOverflow(distance > 1);
      if (distance <= 1) return;
      if (reduced) {
        setVisible(fittingChips(strip, box.clientWidth - MORE_CHIP_PX));
        return;
      }
      animation = pingPong(strip, distance);
    };
    const row = box.closest("a");
    const pause = (): void => animation?.pause();
    const play = (): void => void animation?.play();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    row?.addEventListener("mouseenter", pause);
    row?.addEventListener("mouseleave", play);
    row?.addEventListener("focusin", pause);
    row?.addEventListener("focusout", play);
    return () => {
      observer.disconnect();
      animation?.cancel();
      row?.removeEventListener("mouseenter", pause);
      row?.removeEventListener("mouseleave", play);
      row?.removeEventListener("focusin", pause);
      row?.removeEventListener("focusout", play);
    };
  }, [signature]);
  const variant = TIER_BADGE[tone];
  return (
    <span ref={clip} className={styles.chipClip} data-overflow={overflow} aria-hidden="true">
      <span ref={track} className={styles.chipTrack}>
        {labels.slice(0, visible).map((label) => (
          <Badge key={label} variant={variant}>
            {label}
          </Badge>
        ))}
        {hidden > 0 && <Badge variant={variant}>+{hidden}</Badge>}
      </span>
    </span>
  );
}

/** How many chips end before `width`, at least one. */
function fittingChips(strip: HTMLElement, width: number): number {
  const chips = [...strip.children] as HTMLElement[];
  const fitting = chips.filter((chip) => chip.offsetLeft + chip.offsetWidth <= width).length;
  return Math.max(1, fitting);
}

/** Linear travel to the end and back, resting at both ends. */
function pingPong(strip: HTMLElement, distance: number): Animation {
  const travel = (distance / PIXELS_PER_SECOND) * MS_PER_SECOND;
  const rest = END_PAUSE_MS / 2;
  const duration = travel + rest * 2;
  const start = rest / duration;
  const end = (rest + travel) / duration;
  return strip.animate(
    [
      { transform: "translateX(0)", offset: 0 },
      { transform: "translateX(0)", offset: start },
      { transform: `translateX(${-distance}px)`, offset: end },
      { transform: `translateX(${-distance}px)`, offset: 1 },
    ],
    { duration, iterations: Number.POSITIVE_INFINITY, direction: "alternate", easing: "linear" },
  );
}
