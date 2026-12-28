import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { db } from "@lazuli/db";
import {
  saveStudentLedgerInputSchema,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";
import { ADMIN, ensureAdminUser } from "../support/finance-test-support.js";
import { newCharge } from "../support/ledger-scenario.js";
import { now } from "../support/restructure-scenario.js";

const PERSON = {
  name: "Tio de teste",
  documentType: "CPF" as const,
  documentNumber: "11144477735",
  phone: "82999990000",
};
const OPTIONS = { timeout: 30_000 };
void before(ensureAdminUser);
void after(() => db.$disconnect());

const save = (values: SaveStudentLedgerInput): Promise<StudentLedger> =>
  db.$transaction(
    (tx) => finance(tx, ADMIN.id).saveStudentLedger(values, { actorName: "Financeiro", now }),
    OPTIONS,
  );

/** Committed, because each click is a transaction of its own. */
async function committed(
  work: (studentId: string, request: () => SaveStudentLedgerInput) => Promise<void>,
): Promise<void> {
  const { id: studentId } = await db.student.create({ data: { fullName: "Aluna de teste" } });
  const { version } = await finance(db, ADMIN.id).studentLedger({ studentId, now });
  try {
    await work(studentId, () =>
      saveStudentLedgerInputSchema.parse({
        studentId,
        commandId: randomUUID(),
        version,
        text: "Livro lançado",
        enrollments: { put: [], remove: [] },
        charges: {
          put: [newCharge({ kind: "MATERIAL", description: "Livro usado" })],
          remove: [],
        },
        newPayer: PERSON,
      }),
    );
  } finally {
    const deletedAt = {};
    const beneficiaries = { some: { studentId, deletedAt } };
    const orders = await db.order.findMany({
      where: { beneficiaries, deletedAt },
      select: { id: true },
    });
    const orderId = { in: orders.map(({ id }) => id) };
    await db.studentLedgerChange.deleteMany({ where: { studentId } });
    await db.studentLedgerCommand.deleteMany({ where: { studentId } });
    await db.installment.deleteMany({ where: { orderId, deletedAt } });
    await db.orderBeneficiary.deleteMany({ where: { orderId, deletedAt } });
    await db.materialOrderItem.deleteMany({ where: { orderId } });
    await db.materialOrder.deleteMany({ where: { orderId } });
    await db.order.deleteMany({ where: { id: orderId, deletedAt } });
    await db.payer.deleteMany({ where: { documentNumber: PERSON.documentNumber } });
    await db.student.deleteMany({ where: { id: studentId, deletedAt } });
  }
}

/** Two people with the same page open, each selling the same book of the catalog. */
void test("the same book sold twice at the same time is one sale, and another only when confirmed", async () => {
  const key = randomUUID();
  const line = await db.productLine.create({
    data: {
      key,
      name: key,
      tracks: {
        create: {
          name: key,
          stages: { create: { name: "Essentials 1", internalCode: "E1", sequence: 1 } },
        },
      },
    },
    include: { tracks: { include: { stages: true } } },
  });
  const [track] = line.tracks;
  const stageId = track!.stages[0]!.id;
  try {
    await committed(async (studentId, request) => {
      const sale = (extra: Partial<SaveStudentLedgerInput> = {}): SaveStudentLedgerInput => {
        const values = request();
        const chargeIds = values.charges.put.map(({ id }) => id);
        return {
          ...values,
          books: [{ stageIds: [stageId], chargeIds, seenPriceCents: null }],
          ...extra,
        };
      };
      const sales = (): Promise<number> =>
        db.materialOrder.count({ where: { stageId, order: { deletedAt: null } } });
      const results = await Promise.allSettled([save(sale()), save(sale())]);
      assert.deepEqual(results.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
      assert.equal(await sales(), 1);
      const { version, details } = await finance(db, ADMIN.id).studentLedger({ studentId, now });
      const [seen] = details.soldBooks;
      const confirmed = (): SaveStudentLedgerInput => {
        const values = sale({ version, newPayer: undefined });
        return {
          ...values,
          books: values.books!.map((book) => ({ ...book, soldBeforeIds: [seen!.orderId] })),
        };
      };
      await assert.rejects(save(sale({ version, newPayer: undefined })), /já foi vendido/);
      const both = await Promise.allSettled([save(confirmed()), save(confirmed())]);
      assert.deepEqual(both.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
      assert.equal(await sales(), 2);
    });
  } finally {
    await db.stage.deleteMany({ where: { trackId: track!.id } });
    await db.track.delete({ where: { id: track!.id } });
    await db.productLine.delete({ where: { id: line.id } });
  }
});

const written = async (studentId: string): Promise<number[]> => [
  await db.order.count({ where: { beneficiaries: { some: { studentId } } } }),
  await db.payer.count({ where: { documentNumber: PERSON.documentNumber } }),
  await db.studentLedgerChange.count({ where: { studentId } }),
];

void test("two clicks at the same time save one charge and one payer", async () => {
  await committed(async (studentId, request) => {
    const values = request();
    const [first, second] = await Promise.all([save(values), save(values)]);
    assert.equal(first.version, second.version);
    assert.equal(first.charges.length, 1);
    assert.deepEqual(await written(studentId), [1, 1, 1]);
  });
});

void test("two screens at the same time: one saves and the other is told to look again", async () => {
  await committed(async (studentId, request) => {
    const results = await Promise.allSettled([save(request()), save(request())]);
    const refused = results.filter((result) => result.status === "rejected");
    assert.equal(refused.length, 1);
    assert.match(String(refused[0]!.reason), /mudou em outra tela/);
    assert.deepEqual(await written(studentId), [1, 1, 1]);
  });
});
