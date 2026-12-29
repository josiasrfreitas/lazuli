import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { KEEP_PLAN } from "@lazuli/db/kept-plan";
import { readStudentLedgers } from "../../src/finance/index.js";
import { now, scenario } from "../support/restructure-scenario.js";

/** From here on PostgreSQL may use one plan for every student instead of one for each reading. */
const READINGS = 8;

void after(() => db.$disconnect());

void test("the finance of a student is read by one kept plan, for each one what is theirs", async () => {
  const lines: [string, number][] = [
    ["2026-01-10", 10_000],
    ["2026-02-10", 20_000],
  ];
  await scenario({ lines }, async ({ tx, service, contractId }) => {
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const other = await tx.student.create({ data: { id: randomUUID(), fullName: "Outra Pessoa" } });
    const keptPlans = async (): Promise<number> => {
      const kept = await tx.$queryRaw<object[]>`
        select name from pg_prepared_statements where starts_with(ltrim(statement), ${KEEP_PLAN})
      `;
      return kept.length;
    };
    for (let reading = 0; reading < READINGS; reading += 1) {
      const ledger = await service.studentLedger({ studentId, now });
      assert.deepEqual(
        ledger.charges.map(({ due, cents }) => [due, cents]),
        lines,
      );
      const none = await service.studentLedger({ studentId: other.id, now });
      assert.deepEqual(none.charges, []);
    }
    assert.equal(await keptPlans(), 1);
    // What was written after the plan was made is read all the same, as by a reading without it.
    await tx.installment.updateMany({
      where: { order: { contractId }, amountCents: 20_000 },
      data: { amountCents: 25_000 },
    });
    const [listed] = await readStudentLedgers(tx, { studentIds: [studentId], now });
    const ledger = await service.studentLedger({ studentId, now });
    assert.deepEqual(ledger, listed);
    assert.equal(ledger.charges[1]?.cents, 25_000);
    assert.equal(await keptPlans(), 1);
  });
});
