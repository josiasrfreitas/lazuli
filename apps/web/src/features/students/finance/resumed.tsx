"use client";
import { useState, type ReactElement } from "react";
import copyPt from "../../../i18n/pt";
import styles from "./panel.module.css";

/** Said only when something typed before is back, with the way out of it. */
export function Resumed({
  kept: { resumed, changed, restart },
}: {
  kept: { resumed: boolean; changed: boolean; restart: () => void };
}): ReactElement | null {
  const [came] = useState(resumed);
  if (!came) return null;
  return (
    <span className={styles.resumed} data-over={!resumed || undefined} role="status">
      {changed ? copyPt.ledgerResumedOther : copyPt.ledgerResumedHere}{" "}
      <button className={styles.link} onClick={restart} type="button">
        {copyPt.discard}
      </button>
    </span>
  );
}
