import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import styles from "./assistant.module.css";

/**
 * What Lápis is doing. The drawing is still the same in every pose: `data-pose` and the `stem` and
 * `foot` groups are the place its animation will take.
 */
export type LapisPose = "idle" | "thinking" | "answering" | "lost";

/** The L of Lápis ("A · Serifa"): the pencil is the stem and the line it drew is the foot. */
export function LapisMark({
  pose = "idle",
  size = "sm",
}: {
  pose?: LapisPose;
  size?: "sm" | "lg";
}): ReactElement {
  return (
    <svg
      aria-hidden="true"
      className={cn(styles.mark, size === "lg" && styles.markLarge)}
      data-pose={pose}
      fill="currentColor"
      focusable="false"
      viewBox="0 0 200 200"
    >
      <path
        d="M51 171Q122 172 140 163Q155 158 165 130L170 131L160 181L29 180V176Z"
        data-part="foot"
        fillRule="evenodd"
      />
      <g data-part="stem" transform="rotate(4 63 174)">
        <path d="M19 20H109V25Q81 25 81 38V139H45V38Q45 26 19 25Z" />
        <path className={styles.markShade} d="M63 139V27Q73.8 27 81 38V139Z" />
        <path className={styles.markWood} d="M45 139Q54 128 63 139Q72 128 81 139L63 174Z" />
        <path className={styles.markGrain} d="M63 139Q67.68 133.5 72 133.5L63 174Z" />
        <path className={styles.markLead} d="M63 174L56.7 161.75h12.6Z" />
      </g>
    </svg>
  );
}
