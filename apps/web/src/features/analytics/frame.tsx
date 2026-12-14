import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import motion from "../catalog-blocks/motion.module.css";
import styles from "./frame.module.css";

/*
 * The frame of composition A, extracted from the Início workshop (`inicio-workshop/alt-a`): the
 * Analytics page uses it today; the Início will pass its Pendências panel as `aside`.
 */

export function PageFrameA({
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
