import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { getDatabaseProcessEnvironment, getDatabaseUrl } from "../../src/config.js";

const script = fileURLToPath(
  new URL("../../../../infra/deploy/link-adjustments.mjs", import.meta.url),
);
const WORDS = "Encargos perdoados no recebimento";

// Waivers were first written as a type of their own; the links are the same after its conversion.
for (const waiver of ["CORRECTION", "DISCOUNT"])
  void it(`links existing entries to their receipt or negotiation, even with equal words (${waiver})`, () =>
    assertLinks(waiver));

async function assertLinks(waiver: string): Promise<void> {
  const client = new pg.Client({ connectionString: getDatabaseUrl() });
  await client.connect();
  const schema = `link_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(getDatabaseUrl());
  url.searchParams.set("options", `-c search_path=${schema}`);
  const link = (): { code: number | null; output: string[] } => {
    const env = { ...getDatabaseProcessEnvironment(), DATABASE_URL: url.href };
    const { status, stdout } = spawnSync("node", [script], { env, encoding: "utf8" });
    return { code: status, output: stdout.trim().split("\n") };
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
        effective_date date, created_at timestamptz, deleted_at timestamptz,
        role "InstallmentAdjustmentRole", payment_allocation_id uuid, agreement_id uuid)`);
    const id = (digit: number): string => `00000000-0000-4000-8000-00000000000${digit}`;
    // On 10/02: a receipt that waived 500, then a negotiation of 500 typed with the same words.
    await client.query(`
      INSERT INTO "Installment" VALUES ('${id(7)}'), ('${id(8)}'), ('${id(9)}');
      INSERT INTO "PaymentEntry" VALUES
        ('${id(1)}', '2026-02-10', '2026-02-10 12:00:05Z'), ('${id(2)}', '2026-03-10', '2026-03-10 12:00:05Z'),
        ('${id(6)}', '2026-02-10', '2026-02-10 12:00:05Z');
      INSERT INTO "PaymentAllocation" (id, installment_id, payment_entry_id) VALUES ('${id(3)}', '${id(8)}', '${id(1)}'), ('${id(4)}', '${id(8)}', '${id(2)}'),
        ('${id(6)}', '${id(7)}', '${id(1)}'), ('${id(7)}', '${id(7)}', '${id(6)}');
      INSERT INTO "InstallmentAgreement" VALUES
        ('${id(5)}', '${id(8)}', '2026-02-10', '${WORDS}', 500, '2026-02-10 13:00:05Z');
      INSERT INTO "InstallmentAdjustment"
        (name, installment_id, type, charge_only, reason, amount_cents, effective_date, created_at) VALUES
        ('receipt interest', '${id(8)}', 'INTEREST', false, 'Juros contratuais', 667, '2026-02-10', '2026-02-10 12:00:01Z'),
        ('receipt waiver', '${id(8)}', '${waiver}', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 12:00:02Z'),
        ('agreed interest', '${id(8)}', 'INTEREST', false, 'Juros apurados na tratativa', 100, '2026-02-10', '2026-02-10 13:00:01Z'),
        ('agreed waiver', '${id(8)}', '${waiver}', true, '${WORDS}', -500, '2026-02-10', '2026-02-10 13:00:02Z'),
        ('granted', '${id(8)}', 'DISCOUNT', false, 'Desconto de pontualidade concedido fora do prazo', -9, '2026-03-10', '2026-03-10 12:00:01Z'),
        ('typed by staff', '${id(8)}', '${waiver}', false, '${WORDS}', -30, '2026-03-10', '2026-03-10 12:00:02Z'),
        ('two receipts at once', '${id(7)}', 'LATE_FEE', true, 'Multa informada no recebimento', 444, '2026-02-10', '2026-02-10 12:00:01Z'),
        ('no receipt', '${id(9)}', 'INTEREST', false, 'Juros contratuais', 5, '2026-02-10', '2026-02-10 12:00:01Z')`);
    const left = [
      "2 left as they were (1 tied, 1 without a source)",
      `installment ${id(7)}: 1 tied, 0 without a source`,
      `installment ${id(9)}: 0 tied, 1 without a source`,
    ];
    assert.deepEqual(link(), {
      code: 3,
      output: [`REVIEW: 5 entries linked, ${left[0]}`, ...left.slice(1)],
    });
    assert.deepEqual(link(), {
      code: 3,
      output: [`REVIEW: 0 entries linked, ${left[0]}`, ...left.slice(1)],
    });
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
      "two receipts at once": [null, null],
      "no receipt": [null, null],
    });
    const granted = await client.query(
      `SELECT id FROM "PaymentAllocation" WHERE grants_punctuality`,
    );
    assert.deepEqual(granted.rows, [{ id: id(4) }]);
    await client.query(`DELETE FROM "InstallmentAdjustment" WHERE installment_id <> '${id(8)}'`);
    assert.deepEqual(link(), { code: 0, output: ["PASS: 0 entries linked"] });
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
}
