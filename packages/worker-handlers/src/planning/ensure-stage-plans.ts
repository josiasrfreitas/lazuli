import type { DatabaseClient } from "@lazuli/db";
import { reportError } from "@lazuli/logging";
import { ensureStagePlans, type StagePlanSweep } from "@lazuli/api/stage-plans";

/** Daily sweep after enrollment actions; failures are reported without student identities. */
export async function ensureCurrentStagePlans(
  database: DatabaseClient,
  now: Date,
): Promise<StagePlanSweep> {
  return ensureStagePlans(database, {
    now,
    onError: (error) => reportError(error, { service: "worker", operation: "stage-plans" }),
  });
}
