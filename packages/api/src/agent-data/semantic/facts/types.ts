import type { TransactionClient } from "@lazuli/db";
import type { DatasetRequest } from "../../../catalog/datasets/receivables.js";
export type FactScope = {
  db: TransactionClient["$kysely"];
  today: string;
  request: Pick<DatasetRequest, "period" | "filters"> & { groupBy: readonly string[] };
};
export type Event = { day: Date; student_id: string | null; enrollment_id: string | null };
