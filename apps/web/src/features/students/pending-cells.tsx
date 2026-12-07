import type { ReactElement } from "react";

import type { StudentPendingFacts, StudentPendingKind } from "@lazuli/validators";
import { Badge, cn, TableCell } from "@lazuli/ui";

import type { ColumnSpec, ExtraColumnId } from "./pending-columns";
import { pendingCellVm, TONE_BADGE, type UrgencyTone } from "./pending-facts-vm";

const TONE_TEXT: Record<UrgencyTone, string> = {
  critical: "text-destructive",
  attention: "text-warning",
  info: "text-info",
  calm: "text-muted-foreground",
  plain: "",
  empty: "text-muted-foreground",
};

/** One cell of a pending column: a toned fact with an optional quiet detail, or status badges. */
export function PendingCell({
  column,
  facts,
  kinds,
}: {
  column: ColumnSpec & { id: ExtraColumnId };
  facts: StudentPendingFacts | undefined;
  kinds: readonly StudentPendingKind[];
}): ReactElement {
  const vm = pendingCellVm({ column: column.id, facts, kinds });
  if (vm.kind === "badges") {
    return (
      <TableCell>
        <div className="flex flex-wrap items-center gap-1">
          {vm.badges.map((badge) => (
            <Badge key={badge.label} variant={TONE_BADGE[badge.tone]}>
              {badge.label}
            </Badge>
          ))}
        </div>
      </TableCell>
    );
  }
  return (
    <TableCell numeric={column.numeric} className={cn(column.centered && "text-center")}>
      <span
        className={cn("block truncate", TONE_TEXT[vm.tone], vm.numeric && "font-numeric")}
        title={vm.label}
      >
        {vm.label}
      </span>
      {vm.detail ? (
        <span className="block truncate text-caption text-muted-foreground">{vm.detail}</span>
      ) : null}
    </TableCell>
  );
}
