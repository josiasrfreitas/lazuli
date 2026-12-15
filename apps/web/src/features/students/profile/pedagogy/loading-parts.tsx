import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import cards from "~/features/analytics/cards.module.css";

/** A `Stat` before its number: the same label and line boxes, so the value only takes its place. */
export function StatLoading({
  label,
  detail = false,
  lead = false,
}: {
  label: string;
  detail?: boolean;
  lead?: boolean;
}): ReactElement {
  return (
    <div className={cn(cards.stat, lead && cards.lead)}>
      <dt>{label}</dt>
      <dd>
        <InlineSkeleton shape="block" className={lead ? "h-6 w-16" : "h-5 w-12"} />
      </dd>
      {detail ? (
        <dd>
          <InlineSkeleton className="w-28 max-w-full" />
        </dd>
      ) : null}
    </div>
  );
}
