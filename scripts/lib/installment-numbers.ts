import type { DatabaseClient, TransactionClient } from "../../packages/db/src/client.js";

type Numbered = { installmentId: string; from: number; to: number };
/** Every active installment of one order, with its number before and after the repair. */
export type NumberRecord = { contractId: string; orderId: string; numbers: Numbered[] };
type Outcome = "repaired" | "restored" | "changed since";
export type NumberResult = { record: NumberRecord; outcome: Outcome };
type Row = { id: string; number: number; position: number };

/** Contracts whose tuition has a number beyond how many installments there are ("7 de 6"). */
export async function contractsToRepair(database: DatabaseClient): Promise<string[]> {
  const rows = await database.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT o.contract_id AS id
    FROM "Order" o JOIN "Installment" i ON i.order_id = o.id AND i.deleted_at IS NULL
    WHERE o.kind = 'TUITION' AND o.contract_id IS NOT NULL
      AND o.deleted_at IS NULL AND o.cancelled_at IS NULL
    GROUP BY o.id, o.contract_id
    HAVING max(i.sequence_number) > count(*)
    ORDER BY id`;
  return rows.map((row) => row.id);
}

/** The same order as the app: contract, orders, installments. */
async function lockContract(database: TransactionClient, contractId: string): Promise<void> {
  await database.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contractId}::uuid FOR UPDATE`;
  await database.$queryRaw`
    SELECT id FROM "Order" WHERE contract_id = ${contractId}::uuid ORDER BY id FOR UPDATE`;
  await database.$queryRaw`
    SELECT i.id FROM "Installment" i JOIN "Order" o ON o.id = i.order_id
    WHERE o.contract_id = ${contractId}::uuid ORDER BY i.id FOR UPDATE OF i`;
}

/** Active installments of an active order; none when the order was cancelled meanwhile. */
function orderRows(database: TransactionClient, orderId: string): Promise<Row[]> {
  return database.$queryRaw<Row[]>`
    SELECT i.id, i.sequence_number AS number,
      (row_number() OVER (ORDER BY i.due_date, i.sequence_number))::int AS position
    FROM "Installment" i JOIN "Order" o ON o.id = i.order_id
    WHERE i.order_id = ${orderId}::uuid AND i.deleted_at IS NULL
      AND o.deleted_at IS NULL AND o.cancelled_at IS NULL
    ORDER BY position`;
}

/** Active numbers never repeat, so the rows leave the range in use before taking their own. */
async function writeNumbers(
  database: TransactionClient,
  changes: { id: string; from: number; to: number }[],
): Promise<void> {
  const moving = changes.filter((row) => row.from !== row.to);
  const highest = Math.max(0, ...changes.flatMap((row) => [row.from, row.to]));
  for (const { id, from } of moving)
    await database.$executeRaw`
      UPDATE "Installment" SET sequence_number = ${highest + from} WHERE id = ${id}::uuid`;
  for (const { id, to } of moving)
    await database.$executeRaw`
      UPDATE "Installment" SET sequence_number = ${to}, updated_at = now() WHERE id = ${id}::uuid`;
}

/**
 * Renumbers one contract 1..n by due date. `save` receives the old and new numbers before they are
 * committed, so no change can exist without its record. Without `save` nothing is written.
 */
export async function repairContract(
  database: TransactionClient,
  input: { contractId: string; save?: (record: NumberRecord) => void },
): Promise<NumberResult[]> {
  const { contractId, save } = input;
  await lockContract(database, contractId);
  const orders = await database.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order" WHERE contract_id = ${contractId}::uuid AND kind = 'TUITION' ORDER BY id`;
  const results: NumberResult[] = [];
  for (const { id: orderId } of orders) {
    const rows = await orderRows(database, orderId);
    // Read again under the lock: someone may have fixed or cancelled it meanwhile.
    if (Math.max(0, ...rows.map((row) => row.number)) <= rows.length) continue;
    const numbers = rows.map((row) => ({
      installmentId: row.id,
      from: row.number,
      to: row.position,
    }));
    const record = { contractId, orderId, numbers };
    if (save) {
      await writeNumbers(
        database,
        numbers.map(({ installmentId: id, from, to }) => ({ id, from, to })),
      );
      save(record);
    }
    results.push({ record, outcome: "repaired" });
  }
  return results;
}

/** Puts the old numbers back only while the order still is exactly as the repair left it. */
export async function restoreNumbers(
  database: TransactionClient,
  input: { record: NumberRecord; write: boolean },
): Promise<NumberResult> {
  const { record, write } = input;
  await lockContract(database, record.contractId);
  const rows = await orderRows(database, record.orderId);
  const current = new Map(rows.map((row) => [row.id, row.number]));
  const untouched =
    current.size === record.numbers.length &&
    record.numbers.every((row) => current.get(row.installmentId) === row.to);
  if (!untouched) return { record, outcome: "changed since" };
  if (write)
    await writeNumbers(
      database,
      record.numbers.map((row) => ({ id: row.installmentId, from: row.to, to: row.from })),
    );
  return { record, outcome: "restored" };
}
