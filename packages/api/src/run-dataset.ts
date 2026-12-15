import { AxisValueError } from "./agent-data/query/filter.js";
import { labelClasses } from "./classes/read-labels.js";
import { readPendingSnapshot } from "./dashboard/index.js";
import type { DatabaseClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  type OnAggregate,
  countExcludedStudents,
  readFacts,
  projectFacts,
  validateFacts,
} from "./agent-data/index.js";
import { withChatToolRead } from "./chat/tool-read.js";
import { finance } from "./finance/index.js";
import { validateDataset, projectDataset } from "./catalog/dataset.js";
import type { DatasetRequest } from "./catalog/datasets/receivables.js";
import type { JsonValue } from "./catalog/definition.js";
import type { CatalogResult, CatalogSession } from "./catalog/run.js";

type Session = Pick<CatalogSession, "staffUser" | "client"> & {
  db: DatabaseClient;
  now?: Date;
  onAggregate?: OnAggregate | undefined;
};

// A finance call cannot substitute an outer client, another transaction or a different request.
type BoundDataset = { request: DatasetRequest; today: string };
const authorized = new WeakMap<object, BoundDataset>();
export function datasetRequestFor(transaction: object): BoundDataset {
  const request = authorized.get(transaction);
  if (!request) throw new Error("Dataset requires a bound read-only transaction");
  authorized.delete(transaction);
  return request;
}

export async function runDataset(session: Session, input: JsonValue): Promise<CatalogResult> {
  const legacy = validateDataset(session, input);
  const request = "status" in legacy ? validateFacts(session, input) : { ledger: legacy };
  if (!request) return { status: "invalid", message: "Consulta indisponível." };
  const now = session.now ?? new Date();
  const today = saoPauloDateOnly(now);
  try {
    return await withChatToolRead(session.db, async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
      if (!("ledger" in request)) {
        const target = request.filters.find((filter) => filter.column === "grupo");
        const pending = request.measures.some((name) => name.startsWith("pendencia."))
          ? await readPendingSnapshot(tx, {
              staffUser: { ...session.staffUser!, client: session.client },
              now,
              target: target?.value,
            })
          : undefined;
        const rows = await readFacts({
          pending,
          db: tx.$kysely,
          today,
          request,
          onAggregate: session.onAggregate,
        });
        const excludedStudents =
          request.measures.length === 1 &&
          request.measures[0] === "matricula.ativos" &&
          !request.axisFilters &&
          request.filters.length === 0 &&
          rows.length <= request.limit &&
          !request.period &&
          validateFacts(session, { dataset: "recebiveis", measures: ["aluno.total"], groupBy: [] })
            ? await countExcludedStudents({ db: tx.$kysely, today, request })
            : 0;
        return projectFacts(
          { ...request, pending, excludedStudents },
          await labelClasses(tx, rows),
        );
      }
      const { ledger } = request;
      authorized.set(tx, { request: ledger, today });
      try {
        const rows = await finance(tx, session.staffUser!.id).receivablesDataset();
        return projectDataset(ledger, await labelClasses(tx, rows));
      } finally {
        authorized.delete(tx);
      }
    });
  } catch (error) {
    if (error instanceof AxisValueError)
      return { status: "invalid", code: "unknown_value", message: error.message };
    return { status: "error" };
  }
}
