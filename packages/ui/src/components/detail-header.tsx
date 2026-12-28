import type { AriaAttributes, ReactElement, ReactNode } from "react";
import { cn } from "../lib/utils";

type DetailHeaderProps = Pick<AriaAttributes, "aria-label" | "aria-busy"> & {
  title: ReactNode;
  leading?: ReactNode;
  metadata?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  variant?: "plain" | "card";
  /** `page` is the compact page title (22px) for a listing that reuses this header. */
  size?: "sm" | "md" | "page";
  metadataPlacement?: "inline" | "below";
};

/** Page identity and optional facts. Put navigation or actions in the trailing slot. */
export function DetailHeader({
  title,
  leading,
  metadata,
  actions,
  children,
  variant = "plain",
  size = "md",
  metadataPlacement = "inline",
  ...aria
}: DetailHeaderProps): ReactElement {
  return (
    <header
      {...aria}
      data-slot="detail-header"
      className={cn(
        "grid min-w-0",
        // Pedra: the card band is a surface tone with no line (edges kept, transparent, so the box
        // does not move); the teacher area keeps the outlined accent band.
        variant === "card"
          ? "gap-4 border border-transparent bg-card px-5 py-4 teacher:border-border teacher:bg-accent"
          : "gap-2 pb-2",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
        <div
          className={cn(
            "mr-auto min-w-0",
            metadataPlacement === "below" ? "grid gap-1" : "flex flex-wrap items-center gap-3",
          )}
        >
          {leading}
          <h1
            className={cn(
              "break-words font-display font-medium text-heading",
              size === "page" ? "text-page-title" : "text-h2 tracking-tight",
              size === "md" && "sm:text-3xl",
            )}
          >
            {title}
          </h1>
          {metadata}
        </div>
        {actions}
      </div>
      {children && (
        <div
          className={
            variant === "card"
              ? "border-t border-transparent pt-4 teacher:border-border/60"
              : undefined
          }
        >
          {children}
        </div>
      )}
    </header>
  );
}

/** Compact definition list for entity facts; labels remain next to their values. */
export function DetailFacts({
  children,
  layout = "inline",
}: {
  children: ReactNode;
  layout?: "inline" | "columns";
}): ReactElement {
  return (
    <dl
      data-slot="detail-facts"
      data-layout={layout}
      className={cn(
        "group/detail-facts min-w-0",
        layout === "columns"
          ? "grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4"
          : "flex flex-wrap items-center gap-x-6 gap-y-1",
      )}
    >
      {children}
    </dl>
  );
}

export function DetailFact({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  /** Two columns, for a fact told in a line. */
  wide?: boolean;
}): ReactElement {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-baseline gap-x-2 group-data-[layout=columns]/detail-facts:flex-col group-data-[layout=columns]/detail-facts:gap-y-1",
        wide && "sm:group-data-[layout=columns]/detail-facts:col-span-2",
      )}
    >
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-base group-data-[layout=columns]/detail-facts:flex group-data-[layout=columns]/detail-facts:min-h-control-sm group-data-[layout=columns]/detail-facts:items-center sm:text-sm">
        {children}
      </dd>
    </div>
  );
}
