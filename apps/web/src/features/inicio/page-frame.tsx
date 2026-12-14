import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./page-frame.module.css";

/* The Início's page frame (composition A): header, then the body with an optional side panel. */
export function PageFrame({
  title,
  context,
  actions,
  aside,
  children,
}: {
  title: string;
  context?: ReactNode;
  actions?: ReactNode;
  /** A side panel on the right, pushing the main area while open. */
  aside?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={styles.page}>
      <header className={cn(styles.header, motion.enter)}>
        <h1 className={styles.title}>{title}</h1>
        {context ? <span className={styles.context}>{context}</span> : null}
        {actions ? <div className={styles.headerEnd}>{actions}</div> : null}
      </header>
      <div className={styles.body} data-aside={aside ? "true" : "false"}>
        <div className={styles.main}>{children}</div>
        {aside ?? null}
      </div>
    </div>
  );
}
