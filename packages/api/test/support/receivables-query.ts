import type { DatabaseClient } from "@lazuli/db";
import { withChatToolRead } from "../../src/chat/tool-read.js";
import { finance } from "../../src/finance/index.js";
import { runDataset } from "../../src/catalog/dataset.js";
import type { JsonValue } from "../../src/catalog/definition.js";
import type { CatalogSession, CatalogResult } from "../../src/catalog/run.js";

export function readDataset(
  { db, ...identity }: Pick<CatalogSession, "staffUser" | "client"> & { db: DatabaseClient },
  input: JsonValue,
): Promise<CatalogResult> {
  return runDataset(
    {
      identity,
      read: (request) =>
        withChatToolRead(db, async (tx) => {
          await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
          return finance(tx, identity.staffUser!.id).receivablesDataset(request);
        }),
    },
    input,
  );
}
