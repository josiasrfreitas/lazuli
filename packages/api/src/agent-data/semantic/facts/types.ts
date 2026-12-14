import type { TransactionClient } from "@lazuli/db";
import type { FactRequest } from "../../query/request.js";
import type { PendingSnapshot } from "../../../dashboard/index.js";
export type FactScope = {
  db: TransactionClient["$kysely"];
  today: string;
  pending?: Pick<PendingSnapshot, "rows" | "unavailable"> | undefined;
  request: Pick<FactRequest, "period" | "filters"> & {
    groupBy: readonly string[];
    measures?: readonly string[];
  };
};
export type Event = { day: Date; student_id: string | null; enrollment_id: string | null };
