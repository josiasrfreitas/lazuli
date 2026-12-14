import type { StaffUser } from "../../trpc/context.js";
import type { CatalogResult } from "../../catalog/run.js";
import type { QueryOutputs } from "../../catalog/model/query.js";
import type { JsonValue } from "../../catalog/definition.js";

import { validateDataset } from "../../catalog/dataset.js";
import { startAudit, type ReadAudit } from "../exposure/audit.js";
const message = "Consulta indisponível.";
const refusal: QueryOutputs = {
  forInterface: { status: "invalid", message },
  forModel: { code: "invalid", message },
};

export async function executeChatDataset(
  plan: {
    access: StaffUser;
    read: ((staff: StaffUser, input: JsonValue) => Promise<CatalogResult>) | undefined;
  },
  call: { input: JsonValue; calls: ReadAudit[]; simulate: boolean },
): Promise<QueryOutputs> {
  const { input } = call;
  const request = validateDataset({ staffUser: plan.access, client: "chat" }, input);
  const record = startAudit(input, "status" in request ? undefined : request);
  call.calls.push(record);
  if ("status" in request) return refusal;
  record.outcome = "error";
  if (!plan.read || call.simulate) return refusal;
  try {
    const result = await plan.read(plan.access, input);
    if (result.status === "ok") {
      record.input.rowCount = result.rows.length;
      record.outcome = "ok";
      return { forInterface: result, forModel: result.model };
    }
    if (result.status !== "error") record.outcome = "denied";
  } catch {
    // Keep the same external refusal even when storage fails.
  }
  return refusal;
}
