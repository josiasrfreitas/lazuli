import { useRef, type ReactElement, type ReactNode } from "react";

import { PagePath, type PagePathProps } from "@lazuli/ui";

import type { Central } from "./data";
import { useFocusOnArrival } from "./memory";
import { PersonSearch } from "./person-search";

/**
 * One frame for the three levels: the path and the search on the first line, what qualifies the
 * page and its actions on the second. It fills what the top bar leaves, so only its content scrolls.
 */
export function Frame({
  id,
  ready,
  central,
  path,
  pager,
  tools,
  lead,
  actions,
  children,
}: {
  /** Which record is on screen: the focus moves when it changes. */
  id: string;
  ready: boolean;
  central: Central;
  path: PagePathProps;
  pager?: ReactNode;
  tools?: ReactNode;
  lead: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  useFocusOnArrival(page, { id, ready });
  return (
    <div ref={page} className="flex h-full min-w-0 flex-col gap-3 px-4 pt-4 sm:px-6">
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto min-w-0">
            <PagePath {...path} />
          </div>
          {pager}
          <PersonSearch central={central} />
          {tools}
        </div>
        <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto flex max-w-full min-w-0 items-center gap-3">{lead}</div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      </header>
      {children}
    </div>
  );
}

/** Four equal columns shared by every level: a room in the school is one of them. */
export const GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
