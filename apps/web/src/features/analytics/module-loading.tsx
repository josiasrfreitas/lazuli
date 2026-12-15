import copyPt from "../../i18n/pt";
import { InlineSkeleton } from "@lazuli/ui/components/inline-skeleton";
import type { ReactElement } from "react";

import styles from "./cards.module.css";

/** A module's chunk on its way: the toolbar line and two cards, so the page does not jump. */
export function ModuleLoading(): ReactElement {
  return (
    <div aria-busy="true" aria-label={copyPt.loading} className={styles.loading} role="status">
      <InlineSkeleton shape="block" className="h-12 w-full" />
      <div className={styles.grid}>
        <LoadingCard />
        <LoadingCard />
      </div>
    </div>
  );
}

/** The card stays still; only the blocks inside it breathe. */
function LoadingCard(): ReactElement {
  return (
    <div className={styles.loadingCard}>
      <InlineSkeleton className="h-4 w-40 max-w-full" />
      <InlineSkeleton shape="block" className="h-32 w-full" />
    </div>
  );
}
