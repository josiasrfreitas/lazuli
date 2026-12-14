import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import styles from "./lead-workspace.module.css";

/** Facts per record section while loading: profile, how they arrived, contact. */
const PROFILE_FACTS = 4;
const CONTACT_FACTS = 3;
const SECTION_FACTS = [PROFILE_FACTS, 2, CONTACT_FACTS] as const;
const VALUES = [
  <InlineSkeleton key="profile" className="h-4 w-24" />,
  <InlineSkeleton key="source" className="h-4 w-20" />,
  <InlineSkeleton key="contact" className="h-4 w-28" />,
  <InlineSkeleton key="short" className="h-4 w-16" />,
];

function Fact({ index }: { index: number }): ReactElement {
  return (
    <div>
      <dt>
        <InlineSkeleton className="h-3 w-20" />
      </dt>
      <dd>{VALUES[index % VALUES.length]}</dd>
    </div>
  );
}

/**
 * The lead page drawn in its loaded geometry: the record on the left, the next meeting and the
 * pending allocation in the rail. It reuses the page's own grid, so nothing moves on arrival.
 */
export function LeadPageSkeleton(): ReactElement {
  return (
    <div className={styles.workspace} aria-busy="true">
      <p className="sr-only" role="status">
        {copyPt.loadingLead}
      </p>
      <div className="flex min-h-11 items-center justify-between gap-5 pb-2" aria-hidden="true">
        <div className="flex items-center gap-3">
          <InlineSkeleton shape="block" className="h-8 w-64 max-w-[60vw]" />
          <InlineSkeleton shape="block" className="h-5 w-12" />
        </div>
        <InlineSkeleton shape="block" className="h-control-sm w-28 rounded-md max-sm:hidden" />
      </div>
      <div className={styles.layout} aria-hidden="true">
        <div className={styles.record}>
          {SECTION_FACTS.map((facts, section) => (
            <div key={section} className={styles.recordSection}>
              <div className="flex h-6 items-center">
                <InlineSkeleton className="h-3.5 w-32" />
              </div>
              <dl className={styles.facts}>
                {Array.from({ length: facts }, (__, fact) => (
                  <Fact key={fact} index={fact + section} />
                ))}
              </dl>
            </div>
          ))}
        </div>
        <div className={styles.rail}>
          <div className={styles.railSection}>
            <div className="flex h-6 items-center">
              <InlineSkeleton className="h-3.5 w-28" />
            </div>
            <div className={styles.event}>
              <div className={styles.eventMain}>
                <InlineSkeleton shape="block" className="h-20 w-15 shrink-0 rounded-md" />
                <div className="grid flex-1 gap-2.5 pt-1">
                  <InlineSkeleton className="h-4 w-36" />
                  <InlineSkeleton className="h-3 w-40" />
                  <InlineSkeleton className="h-3 w-28" />
                </div>
              </div>
              <div className="grid gap-3 border-t border-border pt-3.5">
                <InlineSkeleton className="h-3 w-48" />
                <InlineSkeleton shape="block" className="h-control-sm w-full rounded-md" />
              </div>
            </div>
          </div>
          <div className={styles.pending}>
            <InlineSkeleton className="h-3.5 w-44" />
            <InlineSkeleton className="h-3 w-full" />
            <InlineSkeleton className="h-3 w-3/4" />
            <InlineSkeleton shape="block" className="mt-1 h-8 w-44 rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}
