import copyPt from "../../i18n/pt";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./cards.module.css";

/** A module's chunk on its way: the toolbar line and two cards, so the page does not jump. */
export function ModuleLoading(): ReactElement {
  return (
    <div aria-busy="true" aria-label={copyPt.loading} className={styles.loading} role="status">
      <span className={cn(styles.loadingBar, motion.shimmer)} />
      <div className={styles.grid}>
        <span className={cn(styles.loadingCard, motion.shimmer)} />
        <span className={cn(styles.loadingCard, motion.shimmer)} />
      </div>
    </div>
  );
}
