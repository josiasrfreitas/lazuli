import type { DatabaseClient } from "@lazuli/db";
import { withChatToolRead } from "./chat/tool-read.js";
import { finance } from "./finance/index.js";
import { validateDataset, projectDataset } from "./catalog/dataset.js";
import type { DatasetRequest } from "./catalog/datasets/receivables.js";
import type { JsonValue } from "./catalog/definition.js";
import type { CatalogResult, CatalogSession } from "./catalog/run.js";

type Session = Pick<CatalogSession, "staffUser" | "client"> & { db: DatabaseClient };

// A finance call cannot substitute an outer client, another transaction or a different request.
const authorized = new WeakMap<object, DatasetRequest>();
export function datasetRequestFor(transaction: object): DatasetRequest {
  const request = authorized.get(transaction);
  if (!request) throw new Error("Dataset requires a bound read-only transaction");
  authorized.delete(transaction);
  return request;
}

export async function runDataset(session: Session, input: JsonValue): Promise<CatalogResult> {
  const request = validateDataset(session, input);
  if ("status" in request) return request;
  const actor = session.staffUser!.id;
  try {
    const rows = await withChatToolRead(session.db, async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
      authorized.set(tx, request);
      try {
        return await finance(tx, actor).receivablesDataset();
      } finally {
        authorized.delete(tx);
      }
    });
    return projectDataset(request, rows);
  } catch {
    return { status: "error" };
  }
}
