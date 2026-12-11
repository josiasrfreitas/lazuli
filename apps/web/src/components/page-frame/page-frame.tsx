import type { ReactNode } from "react";

import styles from "./page-frame.module.css";

/**
 * Viewport-height page frame for the administrative shell (redesign guideline 2): a compact
 * header row (title, optional context line, one primary action) above a body that fills the rest
 * of `main`. The document never scrolls. With `scroll="body"` the body scrolls as a whole; with
 * `scroll="contained"` it clips, and the screen's own table, list or panel scrolls inside it.
 *
 * `data-page-scroll="internal"` tells `main` to stop scrolling (see `app/globals.css`).
 */
export function PageFrame({
  title,
  context,
  actions,
  scroll = "body",
  children,
}: {
  title: ReactNode;
  /** One short line of counts or state beside the title, never a greeting. */
  context?: ReactNode;
  /** The page's single dominant action and, at most, quiet secondary ones. */
  actions?: ReactNode;
  scroll?: "body" | "contained";
  children: ReactNode;
}): ReactNode {
  return (
    <div className={styles.frame} data-page-scroll="internal">
      <header className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {context ? <p className={styles.context}>{context}</p> : null}
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </header>
      <div className={styles.body} data-scroll={scroll}>
        {children}
      </div>
    </div>
  );
}
