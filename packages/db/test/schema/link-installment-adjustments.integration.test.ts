import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import pg from "pg";
import { getDatabaseUrl } from "../../src/config.js";

const migration = await readFile(
  new URL(
    "../../prisma/migrations/20261226190000_link_installment_adjustments/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const WORDS = "Encargos perdoados no recebimento";

void it("links existing entries to their receipt or negotiation, even with equal words", async () => {
  const client = new pg.Client({ connectionString: getDatabaseUrl() });
  await client.connect();
  try {
    await client.query("BEGIN");
    const schema = `link_${randomUUID().replaceAll("-", "")}`;
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}"`);
    await client.query(`
      CREATE TABLE "PaymentEntry" (id uuid PRIMARY KEY, date date, created_at timestamptz);
      CREATE TABLE "PaymentAllocation" (id uuid PRIMARY KEY, installment_id int, payment_entry_id uuid);
      CREATE TABLE "InstallmentAgreement" (id uuid PRIMARY KEY, installment_id int, effective_date date,
        reason text, reduction_cents int, created_at timestamptz);
      CREATE TABLE "InstallmentAdjustment" (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text,
        installment_id int, type text, charge_only boolean, reason text, amount_cents int,
        effective_date date, created_at timestamptz)`);
    const id = (digit: number): string => `00000000-0000-4000-8000-00000000000${digit}`;
    // On 10/02: a receipt that waived 500, then a negotiation of 500 typed with the same words.
    await client.query(`
      INSERT INTO "PaymentEntry" VALUES
        ('${id(1)}', '2026-02-10', '2026-02-10 12:00:05Z'), ('${id(2)}', '2026-03-10', '2026-03-10 12:00:05Z');
      INSERT INTO "PaymentAllocation" VALUES ('${id(3)}', 1, '${id(1)}'), ('${id(4)}', 1, '${id(2)}');
      INSERT INTO "InstallmentAgreement" VALUES
        ('${id(5)}', 1, '2026-02-10', '${WORDS}', 500, '2026-02-10 13:00:05Z');
      INSERT INTO "InstallmentAdjustment"
        (name, installment_id, type, charge_only, reason, amount_cents, effective_date, created_at) VALUES
        ('receipt interest', 1, 'INTEREST', false, 'Juros contratuais', 667, '2026-02-10', '2026-02-10 12:00:01Z'),
        ('receipt waiver', 1, 'CORRECTION', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 12:00:02Z'),
        ('agreed interest', 1, 'INTEREST', false, 'Juros apurados na tratativa', 100, '2026-02-10', '2026-02-10 13:00:01Z'),
        ('agreed waiver', 1, 'CORRECTION', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 13:00:02Z'),
        ('granted', 1, 'DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', -9, '2026-03-10', '2026-03-10 12:00:01Z'),
        ('backdated', 1, 'CORRECTION', true, 'Juros estornados por pagamento com data anterior', -7, '2026-03-10', '2026-03-10 12:00:06Z'),
        ('typed by staff', 1, 'CORRECTION', false, '${WORDS}', -30, '2026-03-10', '2026-03-10 12:00:02Z'),
        ('no receipt', 2, 'INTEREST', false, 'Juros contratuais', 5, '2026-02-10', '2026-02-10 12:00:01Z')`);
    await client.query(migration);
    const { rows } = await client.query<{
      name: string;
      role: string | null;
      payment_allocation_id: string | null;
      agreement_id: string | null;
    }>(`SELECT name, role, payment_allocation_id, agreement_id FROM "InstallmentAdjustment"`);
    const found = new Map(
      rows.map((row) => [row.name, [row.role, row.payment_allocation_id ?? row.agreement_id]]),
    );
    assert.deepEqual(Object.fromEntries(found), {
      "receipt interest": ["RECEIPT_INTEREST", id(3)],
      "receipt waiver": ["RECEIPT_FORGIVENESS", id(3)],
      "agreed interest": ["AGREEMENT_INTEREST", id(5)],
      "agreed waiver": ["AGREEMENT_FORGIVENESS", id(5)],
      granted: ["RECEIPT_PUNCTUALITY", id(4)],
      backdated: ["BACKDATED_INTEREST", null],
      "typed by staff": [null, null],
      "no receipt": [null, null],
    });
    const granted = await client.query(
      `SELECT id FROM "PaymentAllocation" WHERE grants_punctuality`,
    );
    assert.deepEqual(granted.rows, [{ id: id(4) }]);
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
