"use client";

import {
  type ComponentProps,
  createContext,
  forwardRef,
  type ReactElement,
  type ReactNode,
  useContext,
} from "react";
import { ScrollArea } from "@base-ui/react/scroll-area";

import { cn } from "../lib/utils";

export type TableDensity = "dense" | "compact" | "default";

// Density is chosen once on the root and read by the cells, so a header and its
// body cannot drift to different row heights or paddings.
const TableDensityContext = createContext<TableDensity>("default");

// Keep the vertical thumb below the sticky header; native scrollbars span it.
const scrollbarClassName =
  "bg-scrollbar-track opacity-0 transition-opacity duration-fast group-hover/table-scroll:opacity-100 group-focus-within/table-scroll:opacity-100 motion-reduce:transition-none data-[orientation=horizontal]:h-2 data-[orientation=vertical]:w-2";
const thumbClassName = cn(
  "rounded-full border-2 border-transparent bg-scrollbar-thumb bg-clip-padding",
  "hover:bg-scrollbar-thumb-hover",
  "data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full",
);

function TableScrollArea({ children }: { children: ReactNode }): ReactElement {
  return (
    <ScrollArea.Root
      className="group/table-scroll relative flex min-h-0 flex-1 flex-col"
      data-slot="table-scroll-area"
    >
      <ScrollArea.Viewport
        // `relative` keeps off-screen cell labels inside the scroll area instead of widening the page.
        className="relative min-h-0 flex-1 overscroll-x-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
        data-slot="table-viewport"
      >
        {children}
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar
        className={scrollbarClassName}
        orientation="vertical"
        style={{ top: "var(--lz-table-scrollbar-top)" }}
      >
        <ScrollArea.Thumb className={thumbClassName} />
      </ScrollArea.Scrollbar>
      <ScrollArea.Scrollbar className={scrollbarClassName} orientation="horizontal">
        <ScrollArea.Thumb className={thumbClassName} />
      </ScrollArea.Scrollbar>
      <ScrollArea.Corner className="bg-card" />
    </ScrollArea.Root>
  );
}

/** Row height and horizontal cell padding, per density. */
export const tableCellSpacing: Record<TableDensity, string> = {
  dense: "h-9 px-1.5",
  compact: "h-10 px-3",
  default: "h-12.5 px-5 py-1.5",
};

export function useTableDensity(): TableDensity {
  return useContext(TableDensityContext);
}

export type TableContainerProps = ComponentProps<"div"> & {
  /**
   * Pagination or other furniture pinned under the data. It lives outside the
   * scroll region, so it never moves and the scrollbar never runs across it.
   */
  footer?: ReactNode;
  /** Fills the page's remaining height regardless of row count; scrolls inside. */
  viewportBound?: boolean;
};

/**
 * The table's visible boundary. Only the data scrolls inside it; a `footer`
 * stays pinned below. Its viewport-bound form always fills the available page
 * height, so the frame stays put when the page size or row count changes.
 */
export const TableContainer = forwardRef<HTMLDivElement, TableContainerProps>(
  ({ children, className, footer, viewportBound = false, ...props }, ref) => (
    <div
      {...props}
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-lg border border-border bg-card",
        viewportBound && "data-table-frame",
        className,
      )}
      data-slot="table-container"
      ref={ref}
    >
      {viewportBound ? (
        <TableScrollArea>{children}</TableScrollArea>
      ) : (
        <div className="relative overflow-x-auto scrollbar-subtle" data-slot="table-viewport">
          {children}
        </div>
      )}
      {footer === undefined ? null : (
        <div className="shrink-0" data-slot="table-container-footer">
          {footer}
        </div>
      )}
    </div>
  ),
);

TableContainer.displayName = "TableContainer";

export type TableProps = ComponentProps<"table"> & {
  /** Row height and cell padding shared by every cell in this table. */
  density?: TableDensity;
};

/**
 * Semantic tabular data. Wrap it in `TableContainer`, and give it a
 * `TableCaption` or an `aria-label` so the table is announced.
 */
export const Table = forwardRef<HTMLTableElement, TableProps>(
  ({ className, density = "default", ...props }, ref) => (
    <TableDensityContext.Provider value={density}>
      <table
        {...props}
        // The minimum width is what makes the container's scroll deliberate:
        // without it a narrow viewport crushes every column instead of
        // scrolling. Override it per table when the columns need more room.
        className={cn("w-full min-w-lg caption-bottom border-collapse text-caption", className)}
        data-density={density}
        data-slot="table"
        ref={ref}
      />
    </TableDensityContext.Provider>
  ),
);

Table.displayName = "Table";

export type TableHeaderProps = ComponentProps<"thead"> & {
  /** Keeps column labels visible when a viewport-bound table scrolls vertically. */
  sticky?: boolean;
};

export const TableHeader = forwardRef<HTMLTableSectionElement, TableHeaderProps>(
  ({ className, sticky = false, ...props }, ref) => (
    <thead
      {...props}
      className={cn(
        "bg-table-heading [&_tr]:border-b [&_tr]:border-table-heading-border",
        sticky && "sticky top-0 z-10",
        className,
      )}
      data-slot="table-header"
      data-sticky={sticky || undefined}
      ref={ref}
    />
  ),
);

TableHeader.displayName = "TableHeader";

export type TableBodyProps = ComponentProps<"tbody">;

export const TableBody = forwardRef<HTMLTableSectionElement, TableBodyProps>(
  ({ className, ...props }, ref) => (
    <tbody
      {...props}
      className={cn("[&_tr:last-child]:border-0", className)}
      data-slot="table-body"
      ref={ref}
    />
  ),
);

TableBody.displayName = "TableBody";

export type TableFooterProps = ComponentProps<"tfoot">;

export const TableFooter = forwardRef<HTMLTableSectionElement, TableFooterProps>(
  ({ className, ...props }, ref) => (
    <tfoot
      {...props}
      className={cn("border-t border-border bg-muted font-semibold [&_tr]:border-0", className)}
      data-slot="table-footer"
      ref={ref}
    />
  ),
);

TableFooter.displayName = "TableFooter";

export type TableRowProps = ComponentProps<"tr"> & {
  /** Marks the row as picked by a selection control; also sets `aria-selected`. */
  selected?: boolean;
  /** Enables hover feedback for rows that have an interaction. */
  interactive?: boolean;
};

export const TableRow = forwardRef<HTMLTableRowElement, TableRowProps>(
  ({ className, selected = false, interactive = true, ...props }, ref) => (
    <tr
      {...props}
      aria-selected={selected || undefined}
      className={cn(
        "border-b border-border-subtle data-[selected]:bg-(--lz-row-selected)",
        interactive &&
          "transition-colors duration-fast ease-standard hover:bg-(--lz-row-hover) data-[selected]:hover:bg-accent-hover",
        className,
      )}
      data-selected={selected || undefined}
      data-slot="table-row"
      ref={ref}
    />
  ),
);

TableRow.displayName = "TableRow";

function isRowControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    Boolean(
      target.closest("a, button, input, select, textarea, [role='button'], [role='checkbox']"),
    )
  );
}

/** A data row may open a record while links and selection controls keep their native behavior. */
export function TableActionRow({
  selected = false,
  onActivate,
  children,
}: {
  selected?: boolean;
  onActivate?: (() => void) | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <TableRow
      interactive={Boolean(onActivate)}
      selected={selected}
      className={cn(
        selected && "outline outline-1 -outline-offset-1 outline-(color:--lz-row-selected-outline)",
        onActivate &&
          "cursor-pointer hover:bg-(--lz-row-action-hover) focus-within:bg-(--lz-row-action-hover) data-[selected]:focus-within:bg-(--lz-row-selected) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      )}
      tabIndex={onActivate ? 0 : undefined}
      onClick={
        onActivate
          ? (event) => {
              if (event.defaultPrevented || isRowControl(event.target)) return;
              onActivate();
            }
          : undefined
      }
      onKeyDown={
        onActivate
          ? (event) => {
              if (!event.defaultPrevented && event.key === "Enter" && !isRowControl(event.target)) {
                event.preventDefault();
                onActivate();
              }
            }
          : undefined
      }
    >
      {children}
    </TableRow>
  );
}

export type TableCaptionProps = ComponentProps<"caption">;

export const TableCaption = forwardRef<HTMLTableCaptionElement, TableCaptionProps>(
  ({ className, ...props }, ref) => (
    <caption
      {...props}
      className={cn("px-5 py-3 text-left text-caption text-muted-foreground", className)}
      data-slot="table-caption"
      ref={ref}
    />
  ),
);

TableCaption.displayName = "TableCaption";
