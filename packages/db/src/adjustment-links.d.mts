import type { InstallmentAdjustmentRole } from "./generated/prisma/enums.js";

export type AdjustmentOwners = {
  entryId: string;
  installmentId: string;
  role: InstallmentAdjustmentRole;
  /** Every receipt allocation or negotiation that may have made it; empty when there is none. */
  owners: string[];
  certain: boolean;
};

export function linkAdjustments(
  query: (sql: string, values: string[][]) => Promise<AdjustmentOwners[]>,
  installmentIds: string[],
): Promise<{ linked: number; pending: AdjustmentOwners[] }>;
