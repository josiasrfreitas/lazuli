import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import motion from "./motion.module.css";

const BARS = ["h-2/5", "h-3/5", "h-1/2", "h-4/5", "h-2/3", "h-full", "h-3/4", "h-11/12"];
const ROWS = ["w-1/2", "w-2/5", "w-3/5", "w-1/3", "w-1/2"];

/**
 * A light drawing of the answer being prepared: its line of text, then the chart or the table.
 * Every kind takes the height of a drawn chart, so moving between them shifts nothing.
 */
export function AnswerOutline({ kind }: { kind: "chart" | "table" }): ReactElement {
  return (
    <div aria-hidden="true" className={cn("grid gap-4", motion.shimmer)} data-answer-outline={kind}>
      <span className="h-3 w-3/5 rounded-sm bg-muted" />
      {kind === "chart" ? (
        <span className="flex h-52 items-end gap-3 border-b border-border px-2">
          {BARS.map((height) => (
            <span className={cn("flex-1 rounded-t-sm bg-muted", height)} key={height} />
          ))}
        </span>
      ) : (
        <span className="grid h-52 content-between">
          {ROWS.map((width, index) => (
            <span
              className="flex items-center justify-between border-b border-border pb-3"
              key={`${width}-${String(index)}`}
            >
              <span className={cn("h-3 rounded-sm bg-muted", width)} />
              <span className="h-3 w-12 rounded-sm bg-muted" />
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
