/**
 * Renumbers tuition whose numbers go beyond how many installments there are ("parcela 7 de 6").
 * Production only with the owner's approval. Without --apply nothing is written.
 *
 *   node --import tsx scripts/repair-installment-numbers.ts
 *   node --import tsx scripts/repair-installment-numbers.ts --apply --record <new file>
 *   node --import tsx scripts/repair-installment-numbers.ts --reverse <file> [--apply]
 *
 * The record holds only identifiers and numbers. Keep it: it is what --reverse reads.
 */
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from "node:fs";
import { parseArgs } from "node:util";
import { db } from "../packages/db/src/client.js";
import { getDatabaseUrl } from "../packages/db/src/config.js";
import {
  contractsToRepair,
  repairContract,
  restoreNumbers,
  type NumberRecord,
  type NumberResult,
} from "./lib/installment-numbers.js";

const TIMEOUT = { maxWait: 60_000, timeout: 60_000 };
const { values } = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    record: { type: "string" },
    reverse: { type: "string" },
  },
});

function print({ record, outcome }: NumberResult): void {
  const changed = record.numbers.filter((row) => row.from !== row.to);
  const numbers = changed.map((row) => `${row.from}>${row.to}`).join(" ");
  process.stdout.write(`${record.contractId} ${record.orderId} ${outcome}: ${numbers}\n`);
}

async function repair(file: number | undefined): Promise<NumberResult[]> {
  const save = (record: NumberRecord): void => {
    writeSync(file!, `${JSON.stringify(record)}\n`);
    fsyncSync(file!);
  };
  const results: NumberResult[] = [];
  for (const contractId of await contractsToRepair(db)) {
    const done = await db.$transaction(
      (tx) => repairContract(tx, { contractId, ...(file !== undefined && { save }) }),
      TIMEOUT,
    );
    for (const result of done) print(result);
    results.push(...done);
  }
  return results;
}

async function reverse(file: string): Promise<NumberResult[]> {
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const results: NumberResult[] = [];
  for (const line of lines) {
    const record = JSON.parse(line) as NumberRecord;
    const result = await db.$transaction(
      (tx) => restoreNumbers(tx, { record, write: values.apply }),
      TIMEOUT,
    );
    print(result);
    results.push(result);
  }
  return results;
}

async function run(): Promise<NumberResult[]> {
  if (values.reverse) return reverse(values.reverse);
  if (!values.apply) return repair(undefined);
  if (!values.record) throw new Error("--apply needs --record <new file> to keep the old numbers.");
  // Never writes over the record of an earlier run.
  const file = openSync(values.record, "wx");
  try {
    return await repair(file);
  } finally {
    closeSync(file);
  }
}

try {
  const { host, pathname } = new URL(getDatabaseUrl());
  const mode = values.apply ? "writing" : "dry run, nothing is written";
  process.stdout.write(`Database ${host}${pathname}: ${mode}\n`);
  const results = await run();
  const skipped = results.filter((row) => row.outcome === "changed since").length;
  process.stdout.write(`Orders: ${results.length - skipped}, left alone: ${skipped}\n`);
} finally {
  await db.$disconnect();
}
