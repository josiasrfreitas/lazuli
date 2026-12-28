"use client";

import type { HiddenTerm } from "@lazuli/api";
import { cn } from "@lazuli/ui/lib/utils";
import { Eye, EyeOff, Lock } from "lucide-react";
import type { ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import styles from "./hidden-terms.module.css";

function Term({
  term: { text, releasable },
  onRelease,
}: {
  term: HiddenTerm;
  onRelease: ((text: string) => void) | undefined;
}): ReactElement {
  if (!releasable)
    return (
      <span className={styles.term} title={copyPt.assistantHiddenLocked}>
        <Lock aria-hidden="true" className={styles.icon} />
        <span className={styles.text}>{text}</span>
        <span className="sr-only">{copyPt.assistantHiddenLocked}</span>
      </span>
    );
  if (!onRelease)
    return (
      <span className={styles.term}>
        <span className={styles.text}>{text}</span>
      </span>
    );
  const label = formatMessage(copyPt.assistantHiddenRelease, text);
  return (
    <button
      aria-label={label}
      className={cn(styles.term, styles.release)}
      onClick={() => onRelease(text)}
      title={label}
      type="button"
    >
      <span className={styles.text}>{text}</span>
      <Eye aria-hidden="true" className={styles.icon} />
    </button>
  );
}

/** What the question had and Lápis did not read; a word may be let through and asked again. */
export function HiddenTerms({
  terms,
  onRelease,
}: {
  terms: readonly HiddenTerm[];
  /** Absent while an answer arrives, and in every question but the last. */
  onRelease: ((text: string) => void) | undefined;
}): ReactElement {
  return (
    <div className={cn(styles.line, motion.enter)}>
      <span className={styles.label}>
        <EyeOff aria-hidden="true" className={styles.icon} />
        {copyPt.assistantHidden}
      </span>
      {terms.map((term) => (
        <Term key={term.text} onRelease={onRelease} term={term} />
      ))}
    </div>
  );
}
