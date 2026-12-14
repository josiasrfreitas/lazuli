import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db, type Payer } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import { cleanContractPayers, contractPayerFixture } from "../support/contract-payers.js";

const PREFIX = "P06 integration ";
const INSTALLMENTS = 12;

void after(() => cleanContractPayers(PREFIX));

void it("persists typed documents and contacts, reuses a payer for siblings, and keeps homonyms distinct", async () => {
  const values = await contractPayerFixture(PREFIX);
  const first = await db.$transaction((tx) => finance(tx, ADMIN.id).createMonthlyContract(values));
  const payer = await assertCreatedPayer(first.payer.id, values.newPayer);
  const sibling = await db.student.create({
    data: { fullName: `${PREFIX}sibling`, status: "ACTIVE" },
  });
  const { newPayer: _newPayer, ...existing } = values;
  const second = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...existing,
      commandId: randomUUID(),
      studentId: sibling.id,
      payerId: payer.id,
    }),
  );
  assert.equal(second.payer.id, first.payer.id);
  assert.notEqual(second.id, first.id);
  assert.equal(second.student.id, sibling.id);
  // Another student: the same book is never sold twice to one student.
  const other = await db.student.create({
    data: { fullName: `${PREFIX}homonym student`, status: "ACTIVE" },
  });
  const homonym = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...values,
      studentId: other.id,
      commandId: randomUUID(),
      newPayer: {
        name: payer.name,
        documentType: "RG",
        documentNumber: "98.765.432-X",
        phone: "(11) 99876-5432",
      },
    }),
  );
  assert.notEqual(homonym.payer.id, payer.id);
  const found = await finance(db, ADMIN.id).searchContractParties(payer.name);
  assert.equal(
    found.payers.find((row) => row.id === payer.id)?.detail,
    "RG 12.345.678-X · (11) 91234-5678 · maria@example.com",
  );
  assert.deepEqual(
    new Set(found.payers.map((row) => row.id)),
    new Set([payer.id, homonym.payer.id]),
  );
  const empty = await db.payer.findUniqueOrThrow({ where: { id: homonym.payer.id } });
  assert.deepEqual(
    [empty.documentType, empty.documentNumber, empty.phone, empty.email],
    ["RG", "98.765.432-X", "(11) 99876-5432", null],
  );
});

void it("rolls back every write and replays a committed command without another payer", async () => {
  const values = await contractPayerFixture(`${PREFIX}atomic `);
  const studentId = values.studentId;
  assert.ok(studentId);
  await assert.rejects(
    db.$transaction(async (tx) => {
      await finance(tx, ADMIN.id).createMonthlyContract(values);
      throw new Error("P06 simulated commit failure");
    }),
    /P06 simulated commit failure/,
  );
  assert.equal(await db.payer.count({ where: { name: values.newPayer.name } }), 0);
  assert.equal(await db.contract.count({ where: { commandId: values.commandId } }), 0);
  assert.equal(await db.order.count({ where: { contract: { studentId } } }), 0);
  assert.equal(
    await db.installment.count({
      where: { createdById: ADMIN.id, order: { contract: { studentId } } },
    }),
    0,
  );
  const first = await db.$transaction((tx) => finance(tx, ADMIN.id).createMonthlyContract(values));
  const replay = await db.$transaction((tx) => finance(tx, ADMIN.id).createMonthlyContract(values));
  assert.equal(replay.id, first.id);
  assert.equal(replay.payer.id, first.payer.id);
  assert.equal(await db.payer.count({ where: { name: values.newPayer.name } }), 1);
  assert.equal(
    await db.installment.count({ where: { order: { contractId: first.id } } }),
    INSTALLMENTS,
  );
  await assert.rejects(
    db.$transaction((tx) =>
      finance(tx, ADMIN.id).createMonthlyContract({
        ...values,
        newPayer: { ...values.newPayer, phone: "changed" },
      }),
    ),
    /dados diferentes/,
  );
  const persisted = await db.payer.findUniqueOrThrow({ where: { id: first.payer.id } });
  assert.equal(persisted.phone, "(11) 91234-5678");
});

void it("creates a new student and guardian atomically with the payer and contract", async () => {
  const values = await contractPayerFixture(`${PREFIX}new student `);
  const { studentId: _studentId, ...withoutStudent } = values;
  const studentName = `${PREFIX}new student beneficiary`;
  const guardianName = `${PREFIX}new student guardian`;
  const input = {
    ...withoutStudent,
    newStudent: {
      fullName: studentName,
      birthDate: new Date("2015-03-15T00:00:00.000Z"),
      documentType: "RG" as const,
      documentNumber: "new-contract-student",
      phone: "(11) 99999-7777",
      guardian: {
        mode: "create" as const,
        input: {
          fullName: guardianName,
          documentType: "RG" as const,
          documentNumber: "new-contract-guardian",
          phone: "(11) 99999-8888",
        },
      },
    },
  };
  await assert.rejects(
    db.$transaction(async (tx) => {
      await finance(tx, ADMIN.id).createMonthlyContract(input);
      throw new Error("simulated rollback");
    }),
    /simulated rollback/,
  );
  assert.equal(await db.student.count({ where: { fullName: studentName } }), 0);
  assert.equal(await db.guardian.count({ where: { fullName: guardianName } }), 0);
  assert.equal(await db.payer.count({ where: { name: values.newPayer.name } }), 0);
  assert.equal(await db.contract.count({ where: { commandId: input.commandId } }), 0);
  assert.equal(await db.order.count({ where: { contract: { commandId: input.commandId } } }), 0);
  assert.equal(
    await db.installment.count({ where: { order: { contract: { commandId: input.commandId } } } }),
    0,
  );
  const contract = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract(input),
  );
  const student = await db.student.findUniqueOrThrow({
    where: { id: contract.student.id },
    include: { guardian: true },
  });
  assert.equal(student.fullName, studentName);
  assert.equal(student.birthDate?.toISOString(), "2015-03-15T00:00:00.000Z");
  assert.equal(student.guardian?.fullName, guardianName);
  assert.equal(student.guardian?.phone, "(11) 99999-8888");
  assert.equal(await db.payer.count({ where: { name: values.newPayer.name } }), 1);
  const replay = await db.$transaction((tx) => finance(tx, ADMIN.id).createMonthlyContract(input));
  assert.equal(replay.id, contract.id);
  assert.equal(replay.student.id, student.id);
  assert.equal(await db.student.count({ where: { fullName: studentName } }), 1);
  assert.equal(await db.guardian.count({ where: { fullName: guardianName } }), 1);
  assert.equal(await db.contract.count({ where: { commandId: input.commandId } }), 1);
  assert.deepEqual(
    await db.order.findMany({
      where: { contractId: contract.id },
      select: { kind: true },
      orderBy: { kind: "asc" },
    }),
    [{ kind: "TUITION" }, { kind: "MATERIAL" }],
  );
  assert.equal(
    await db.installment.count({ where: { order: { contractId: contract.id } } }),
    INSTALLMENTS,
  );
});

void it("preserves untyped taxId when reused and enforces typed new document numbers", async () => {
  const values = await contractPayerFixture(`${PREFIX}legacy `);
  const legacy = await db.payer.create({
    data: { name: `${PREFIX}legacy payer`, taxId: "unknown-123" },
  });
  const { newPayer: _newPayer, ...existing } = values;
  const created = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({ ...existing, payerId: legacy.id }),
  );
  assert.equal(created.payer.id, legacy.id);
  const payer = await db.payer.findUniqueOrThrow({ where: { id: legacy.id } });
  assert.deepEqual(
    [payer.taxId, payer.documentType, payer.documentNumber],
    ["unknown-123", null, null],
  );
  await assert.rejects(
    db.payer.update({ where: { id: legacy.id }, data: { documentNumber: "123" } }),
    /Payer_document_number_requires_type/,
  );
});

async function assertCreatedPayer(
  id: string,
  expected: Awaited<ReturnType<typeof contractPayerFixture>>["newPayer"],
): Promise<Payer> {
  const payer = await db.payer.findUniqueOrThrow({ where: { id: id } });
  assert.deepEqual(
    {
      name: payer.name,
      documentType: payer.documentType,
      documentNumber: payer.documentNumber,
      phone: payer.phone,
      email: payer.email,
    },
    expected,
  );
  assert.equal(payer.taxId, null);
  assert.equal(payer.createdById, ADMIN.id);
  assert.equal(payer.updatedById, ADMIN.id);
  return payer;
}

void it("keeps a payer CPF in the document pair and the RG beside it", async () => {
  const values = await contractPayerFixture(`${PREFIX}documents `);
  const contract = await db.$transaction((tx) =>
    finance(tx, ADMIN.id).createMonthlyContract({
      ...values,
      newPayer: {
        ...values.newPayer,
        documentType: "CPF",
        documentNumber: "529.982.247-25",
        additionalRg: "12.345.678-X",
      },
    }),
  );
  const payer = await db.payer.findUniqueOrThrow({ where: { id: contract.payer.id } });
  assert.deepEqual(
    [payer.documentType, payer.documentNumber, payer.additionalRg],
    ["CPF", "529.982.247-25", "12.345.678-X"],
  );
  const found = await finance(db, ADMIN.id).searchContractParties(payer.name);
  const row = found.payers.find((item) => item.id === payer.id);
  assert.equal(row?.additionalRg, "12.345.678-X");
  assert.equal(
    row?.detail,
    "CPF 529.982.247-25 · RG 12.345.678-X · (11) 91234-5678 · maria@example.com",
  );
});
