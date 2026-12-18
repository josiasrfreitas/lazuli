import type { ReactElement, ReactNode } from "react";

import { useRender } from "@base-ui/react/use-render";
import { ChevronLeft, ChevronRight } from "lucide-react";

import copyPt from "../i18n/pt.json";
import { cn } from "../lib/utils";
import { buttonVariants } from "./button";
import { IconAction } from "./icon-action";

export type PagePathItem = {
  id: string;
  label: string;
  /** The link of the app's router, such as `<Link href="/turmas" />`. */
  render: NonNullable<useRender.ComponentProps<"a">["render"]>;
};

export type PagePathProps = {
  /** From the farthest level to the nearest one. */
  items?: readonly PagePathItem[];
  /** Leave out when the page has its own title below, as a person does. */
  title?: string | undefined;
  /** A quiet link or state next to the title. */
  children?: ReactNode;
};

function PathLink({ item }: { item: PagePathItem }): ReactElement {
  return useRender({
    render: item.render,
    props: {
      className: cn(buttonVariants({ size: "inline", variant: "link" })),
      children: item.label,
    },
  });
}

function Separator(): ReactElement {
  return <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
}

/** Where the page is, on the same line as its title. The title takes focus on arrival. */
export function PagePath({ items = [], title, children }: PagePathProps): ReactElement {
  return (
    <div className="flex min-h-8 min-w-0 items-center gap-2" data-slot="page-path">
      {items.length > 0 && (
        <nav aria-label={copyPt.pathLabel} className="shrink-0">
          <ol className="flex items-center gap-2">
            {items.map((item, index) => (
              <li className="flex items-center gap-2" key={item.id}>
                <PathLink item={item} />
                {(title !== undefined || index < items.length - 1) && <Separator />}
              </li>
            ))}
          </ol>
        </nav>
      )}
      {title !== undefined && (
        <h1
          className="truncate font-display text-page-title font-medium lining-nums text-heading outline-none"
          data-slot="page-title"
          tabIndex={-1}
        >
          {title}
        </h1>
      )}
      {children}
    </div>
  );
}

export type RecordPagerProps = {
  /** Position in the list the record came from, starting at zero. */
  index: number;
  total: number;
  onMove: (index: number) => void;
  previousLabel?: string;
  nextLabel?: string;
};

/** Previous and next in the list a record came from. Nothing when there is nowhere to go. */
export function RecordPager({
  index,
  total,
  onMove,
  previousLabel = copyPt.previous,
  nextLabel = copyPt.next2,
}: RecordPagerProps): ReactElement | null {
  if (total < 2 || index < 0 || index >= total) return null;
  return (
    <div className="flex items-center gap-1" data-slot="record-pager">
      <IconAction
        disabled={index === 0}
        icon={<ChevronLeft aria-hidden="true" />}
        label={previousLabel}
        onClick={() => onMove(index - 1)}
      />
      <span className="min-w-14 text-center text-caption tabular-nums text-muted-foreground">
        {index + 1} de {total}
      </span>
      <IconAction
        disabled={index === total - 1}
        icon={<ChevronRight aria-hidden="true" />}
        label={nextLabel}
        onClick={() => onMove(index + 1)}
      />
    </div>
  );
}
