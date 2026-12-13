import type { ReactNode } from "react";

import { cn } from "@lazuli/ui";

import { LanguageToggle } from "~/i18n/language-toggle";

export type StatusScreenProps = {
  /** Short classification above the title, such as "Erro 404". */
  code: string;
  title: string;
  /** One supporting sentence; never technical detail or student data. */
  children: ReactNode;
  /** The primary action first, then the secondary ones. */
  actions: ReactNode;
  /** A quiet line under the actions, such as an error reference code. */
  footnote?: ReactNode;
  /** Extra nodes that render nothing visible, such as a session listener. */
  before?: ReactNode;
  /**
   * `page` owns the viewport (403, 404, global error). `inset` sits inside the
   * shell's own `<main>`, so it renders a `div` and fills only that area.
   */
  placement?: "page" | "inset";
  className?: string;
};

/**
 * The frame for the screens that explain why a page did not open: 403, 404 and
 * the error boundaries. It is a single block raised one tone step above the
 * page, centred in the viewport, with no rule, shadow or ornament.
 *
 * It uses only colour roles, so it follows the theme and, if it ever renders
 * under `data-area="teacher"`, the teacher palette.
 */
export function StatusScreen({
  actions,
  before,
  children,
  className,
  code,
  footnote,
  placement = "page",
  title,
}: StatusScreenProps): ReactNode {
  const Root = placement === "page" ? "main" : "div";
  return (
    <Root
      className={cn(
        "flex items-center justify-center bg-background px-4 py-10 font-body text-foreground",
        placement === "page" ? "min-h-svh" : "min-h-full",
        className,
      )}
    >
      {before}
      <section
        aria-labelledby="status-screen-title"
        className="w-full max-w-lg rounded-lg bg-card px-6 py-8 sm:px-10 sm:py-10"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-caption font-medium text-muted-foreground">{code}</p>
          {placement === "page" && <LanguageToggle />}
        </div>
        <h1
          className="mt-2 font-display text-h1 font-medium tracking-tight text-heading"
          id="status-screen-title"
        >
          {title}
        </h1>
        <p className="mt-3 text-body text-muted-foreground">{children}</p>
        <div className="mt-8 flex flex-wrap items-start gap-3">{actions}</div>
        {footnote === undefined ? null : (
          <p className="mt-6 text-caption text-muted-foreground">{footnote}</p>
        )}
      </section>
    </Root>
  );
}
