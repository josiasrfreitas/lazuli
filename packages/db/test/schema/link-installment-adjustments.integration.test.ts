import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { getDatabaseProcessEnvironment, getDatabaseUrl } from "../../src/config.js";

const script = fileURLToPath(
  new URL("../../../../infra/deploy/link-adjustments.mjs", import.meta.url),
);
const WORDS = "Encargos perdoados no recebimento";

void it("links existing entries to their receipt or negotiation, even with equal words", async () => {
  const client = new pg.Client({ connectionString: getDatabaseUrl() });
  await client.connect();
  const schema = `link_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(getDatabaseUrl());
  url.searchParams.set("options", `-c search_path=${schema}`);
  const link = async (): Promise<string> => {
    const env = { ...getDatabaseProcessEnvironment(), DATABASE_URL: url.href };
    const { stdout } = await promisify(execFile)("node", [script], { env });
    return stdout.trim();
  };
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`
      CREATE TYPE "InstallmentAdjustmentRole" AS ENUM ('RECEIPT_INTEREST', 'RECEIPT_PUNCTUALITY',
        'RECEIPT_LATE_FEE', 'RECEIPT_TYPED_INTEREST', 'RECEIPT_REPLACED_INTEREST',
        'RECEIPT_FORGIVENESS', 'AGREEMENT_INTEREST', 'AGREEMENT_FORGIVENESS');
      CREATE TABLE "Installment" (id uuid PRIMARY KEY);
      CREATE TABLE "PaymentEntry" (id uuid PRIMARY KEY, date date, created_at timestamptz);
      CREATE TABLE "PaymentAllocation" (id uuid PRIMARY KEY, installment_id uuid, payment_entry_id uuid,
        grants_punctuality boolean DEFAULT false);
      CREATE TABLE "InstallmentAgreement" (id uuid PRIMARY KEY, installment_id uuid, effective_date date,
        reason text, reduction_cents int, created_at timestamptz);
      CREATE TABLE "InstallmentAdjustment" (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text,
        installment_id uuid, type text, charge_only boolean, reason text, amount_cents int,
        effective_date date, created_at timestamptz,
        role "InstallmentAdjustmentRole", payment_allocation_id uuid, agreement_id uuid)`);
    const id = (digit: number): string => `00000000-0000-4000-8000-00000000000${digit}`;
    // On 10/02: a receipt that waived 500, then a negotiation of 500 typed with the same words.
    await client.query(`
      INSERT INTO "Installment" VALUES ('${id(8)}'), ('${id(9)}');
      INSERT INTO "PaymentEntry" VALUES
        ('${id(1)}', '2026-02-10', '2026-02-10 12:00:05Z'), ('${id(2)}', '2026-03-10', '2026-03-10 12:00:05Z');
      INSERT INTO "PaymentAllocation" (id, installment_id, payment_entry_id) VALUES ('${id(3)}', '${id(8)}', '${id(1)}'), ('${id(4)}', '${id(8)}', '${id(2)}');
      INSERT INTO "InstallmentAgreement" VALUES
        ('${id(5)}', '${id(8)}', '2026-02-10', '${WORDS}', 500, '2026-02-10 13:00:05Z');
      INSERT INTO "InstallmentAdjustment"
        (name, installment_id, type, charge_only, reason, amount_cents, effective_date, created_at) VALUES
        ('receipt interest', '${id(8)}', 'INTEREST', false, 'Juros contratuais', 667, '2026-02-10', '2026-02-10 12:00:01Z'),
        ('receipt waiver', '${id(8)}', 'CORRECTION', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 12:00:02Z'),
        ('agreed interest', '${id(8)}', 'INTEREST', false, 'Juros apurados na tratativa', 100, '2026-02-10', '2026-02-10 13:00:01Z'),
        ('agreed waiver', '${id(8)}', 'CORRECTION', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 13:00:02Z'),
        ('granted', '${id(8)}', 'DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', -9, '2026-03-10', '2026-03-10 12:00:01Z'),
        ('typed by staff', '${id(8)}', 'CORRECTION', false, '${WORDS}', -30, '2026-03-10', '2026-03-10 12:00:02Z'),
        ('no receipt', '${id(9)}', 'INTEREST', false, 'Juros contratuais', 5, '2026-02-10', '2026-02-10 12:00:01Z')`);
    assert.equal(await link(), "PASS: 5 entries linked");
    assert.equal(await link(), "PASS: 0 entries linked");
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
      "typed by staff": [null, null],
      "no receipt": [null, null],
    });
    const granted = await client.query(
      `SELECT id FROM "PaymentAllocation" WHERE grants_punctuality`,
    );
    assert.deepEqual(granted.rows, [{ id: id(4) }]);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
