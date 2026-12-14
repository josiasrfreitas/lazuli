import type { DatabaseClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import { readFacts, projectFacts, validateFacts } from "./agent-data/index.js";
import { withChatToolRead } from "./chat/tool-read.js";
import { finance } from "./finance/index.js";
import { validateDataset, projectDataset } from "./catalog/dataset.js";
import type { DatasetRequest } from "./catalog/datasets/receivables.js";
import type { JsonValue } from "./catalog/definition.js";
import type { CatalogResult, CatalogSession } from "./catalog/run.js";

type Session = Pick<CatalogSession, "staffUser" | "client"> & { db: DatabaseClient; now?: Date };

// A finance call cannot substitute an outer client, another transaction or a different request.
const authorized = new WeakMap<object, DatasetRequest>();
export function datasetRequestFor(transaction: object): DatasetRequest {
  const request = authorized.get(transaction);
  if (!request) throw new Error("Dataset requires a bound read-only transaction");
  authorized.delete(transaction);
  return request;
}

export async function runDataset(session: Session, input: JsonValue): Promise<CatalogResult> {
  const legacy = validateDataset(session, input);
  const request = "status" in legacy ? validateFacts(session, input) : { ledger: legacy };
  if (!request) return { status: "invalid", message: "Consulta indisponível." };
  try {
    return await withChatToolRead(session.db, async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
      if (!("ledger" in request)) {
        const rows = await readFacts({
          db: tx.$kysely,
          today: saoPauloDateOnly(session.now ?? new Date()),
          request,
        });
        return projectFacts(request, rows);
      }
      const { ledger } = request;
      authorized.set(tx, ledger);
      try {
        const rows = await finance(tx, session.staffUser!.id).receivablesDataset();
        return projectDataset(ledger, rows);
      } finally {
        authorized.delete(tx);
      }
    });
  } catch {
    return { status: "error" };
  }
}
