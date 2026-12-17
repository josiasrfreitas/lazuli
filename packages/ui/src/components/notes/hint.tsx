import type { ReactElement } from "react";

import { MessageSquare } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";
import { dayMonth, type Note } from "./model";
import { plainText } from "./text";

type Glimpse = Pick<Note, "body" | "at">;
const counted = (count: number): string => `${count} ${count === 1 ? "anotação" : "anotações"}`;

/** The latest note in two lines, its day and how many there are. For the balloon of something else. */
export function NoteGlimpse({
  count,
  latest,
}: {
  count: number;
  latest?: Glimpse | undefined;
}): ReactElement | null {
  if (count === 0) return null;
  if (!latest) return <span className="mt-1 block opacity-80">{counted(count)}</span>;
  return (
    <span className="mt-1 grid max-w-60 gap-0.5">
      <span className="line-clamp-2" translate="no">
        {plainText(latest.body)}
      </span>
      <span className="opacity-80">
        {dayMonth(latest.at)}
        {count > 1 && `, ${counted(count)}`}
      </span>
    </span>
  );
}

/** The sign that there is something written about a person or a thing in a list. */
export function NoteCount({
  count,
  latest,
}: {
  count: number;
  latest?: Glimpse | undefined;
}): ReactElement | null {
  if (count === 0) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={counted(count)}
        className="inline-flex items-center gap-1 rounded-sm text-caption tabular-nums text-muted-foreground outline-none focus-visible:shadow-focus"
        type="button"
      >
        <MessageSquare aria-hidden="true" className="size-3.5" />
        {count}
      </TooltipTrigger>
      <TooltipContent>
        <NoteGlimpse count={count} latest={latest} />
      </TooltipContent>
    </Tooltip>
  );
}
