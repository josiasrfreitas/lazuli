import type { ReactElement } from "react";

import styles from "~/features/analytics/hub.module.css";
import { ModuleLoading } from "~/features/analytics/module-loading";

/** While the server reads Financeiro's year for an address that opens it, the page's skeleton. */
export default function AnalyticsLoading(): ReactElement {
  return (
    <div className={styles.hub}>
      <ModuleLoading />
    </div>
  );
}
