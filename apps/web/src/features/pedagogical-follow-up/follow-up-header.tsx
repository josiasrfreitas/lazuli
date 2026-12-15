"use client";
import { useId, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ClipboardPlus, MessageSquareWarning, Stethoscope } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../i18n/pt";
import styles from "./follow-up-panel.module.css";

/** The folded line: what it is, its summary and the chevron that opens the list. */
export function FollowUpHeader({
  id,
  title,
  summary,
  expandable,
  open = false,
  onToggle,
  children,
}: {
  id?: string;
  title: string;
  summary: ReactNode;
  expandable: boolean;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={styles.followHeader}>
      <button
        type="button"
        className={styles.followToggle}
        aria-expanded={expandable ? open : undefined}
        aria-controls={expandable ? id : undefined}
        disabled={!expandable}
        onClick={onToggle}
      >
        <MessageSquareWarning aria-hidden="true" />
        <span>
          <strong>{title}</strong>
          <small>{summary}</small>
        </span>
        {expandable && <ChevronDown aria-hidden="true" className={motion.chevron} />}
      </button>
      {children}
    </div>
  );
}

/** Without an occurrence the intervention explains itself instead of failing later. */
export function FollowUpButtons({
  admin,
  hasOccurrence,
  open,
}: {
  admin: boolean;
  hasOccurrence: boolean;
  /** Absent while the records load: the actions keep their place, disabled. */
  open?: (action: "occurrence" | "intervention") => void;
}): ReactElement {
  const reasonId = useId();
  const blocked = Boolean(open) && !hasOccurrence;
  return (
    <div className={styles.followButtons}>
      {admin && blocked && (
        <p id={reasonId} className={styles.reason}>
          {copyPt.interventionNeedsAnIncident}
        </p>
      )}
      {admin && (
        <Button
          size="sm"
          variant="ghost"
          disabled={!open}
          aria-disabled={blocked || undefined}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => {
            if (!blocked) open?.("intervention");
          }}
        >
          <Stethoscope aria-hidden="true" /> {copyPt.registerIntervention}
        </Button>
      )}
      <Button size="sm" variant="secondary" disabled={!open} onClick={() => open?.("occurrence")}>
        <ClipboardPlus aria-hidden="true" /> {copyPt.logIncident}
      </Button>
    </div>
  );
}

/** The line before its code or its records: same frame, title and actions. */
export function FollowUpHeaderLoading({ admin }: { admin: boolean }): ReactElement {
  return (
    <section className={styles.follow} aria-busy="true" aria-label={copyPt.loadingAccompaniment}>
      <FollowUpHeader
        title={copyPt.educationalFollowUp}
        summary={<InlineSkeleton className="w-96 max-w-full" />}
        expandable={false}
      >
        <FollowUpButtons admin={admin} hasOccurrence />
      </FollowUpHeader>
    </section>
  );
}
