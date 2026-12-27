import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { deleteStudent, previewStudentDeletion } from "../../src/students/deletion.js";
import { rolledBack } from "../support/termination-fixture.js";

const NOW = new Date("2026-02-15T15:00:00Z");
const ROUNDS = 6;
const actorId = randomUUID();
const studentId = randomUUID();
const payerId = randomUUID();
const contractId = randomUUID();

/** Committed, because two transactions have to meet over the same rows. */
before(async () => {
  await db.user.create({
    data: {
      id: actorId,
      email: `${actorId}@example.test`,
      name: "Fixture",
      role: "ADMIN",
      isEnabled: true,
    },
  });
  await db.student.create({ data: { id: studentId, fullName: `Fixture ${studentId}` } });
  await db.payer.create({ data: { id: payerId, name: `Fixture ${payerId}` } });
  await db.contract.create({
    data: { id: contractId, studentId, payerId, startsOn: new Date("2026-01-01") },
  });
});
after(async () => {
  await db.contract.deleteMany({ where: { studentId, deletedAt: {} } });
  await db.student.deleteMany({ where: { id: studentId, deletedAt: {} } });
  await db.payer.deleteMany({ where: { id: payerId } });
  await db.user.deleteMany({ where: { id: actorId } });
  await db.$disconnect();
});

async function deletionVersion(): Promise<string> {
  return db.$transaction(async (tx) => {
    const { version } = await previewStudentDeletion({ database: tx, id: studentId, now: NOW });
    return version;
  });
}

void test("deleting a student and ending their contract at once wait for each other", async () => {
  const deletion = { id: studentId, version: await deletionVersion(), reason: "Cadastro repetido" };
  const { version } = await db.$transaction((tx) =>
    finance(tx, actorId).previewTermination(contractId, NOW),
  );
  for (let round = 0; round < ROUNDS; round += 1)
    await Promise.all([
      rolledBack(async (tx) => {
        await deleteStudent({ database: tx, values: deletion, now: NOW });
      }),
      rolledBack(async (tx) => {
        await finance(tx, actorId).confirmTermination(
          {
            contractId,
            commandId: randomUUID(),
            version,
            feeCents: 0,
            retainedChargesCents: 0,
            dueDate: "2026-02-15",
            enrollmentIds: [],
            reason: "Desistiu do curso",
            acknowledged: true,
          },
          NOW,
        );
      }),
    ]);
});

void test("a contract created while the student is being deleted is refused", async () => {
  const version = await deletionVersion();
  const held = new EventTarget();
  const locked = once(held, "locked");
  const deletion = db.$transaction(async (tx) => {
    await deleteStudent({
      database: tx,
      values: { id: studentId, version, reason: "Cadastro repetido" },
      now: NOW,
    });
    held.dispatchEvent(new Event("locked"));
    await tx.$executeRaw`SELECT pg_sleep(0.3)`;
  });
  await locked;
  await assert.rejects(
    db.$transaction((tx) =>
      finance(tx, actorId).createMonthlyContract({
        commandId: randomUUID(),
        studentId,
        payerId,
        agreedOn: "2026-02-15",
        startsOn: "2026-02-15",
        durationMonths: 4,
        firstDueDate: "2026-03-10",
        monthlyAmountCents: 30_000,
      }),
    ),
    /Aluno ou pagador não encontrado/u,
  );
  await deletion;
});
