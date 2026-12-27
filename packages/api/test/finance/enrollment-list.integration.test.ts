import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { scenario, type Scene } from "../support/restructure-scenario.js";

const DUE = "2025-12-10";
const now = new Date("2026-03-17T15:00:00Z");
const base = {
  interestPct: 2,
  term: ["2025-12-01", "2026-12-31"] as [string, string],
  lines: [["2026-12-10", 30_000]] as [string, number][],
};
void after(() => db.$disconnect());

const day = (text: string): Date => new Date(`${text}T00:00:00Z`);
async function registration(
  { tx }: Scene,
  input: { studentId: string; startsOn: string; endsOn: string; endedOn?: string },
): Promise<string> {
  const { studentId, startsOn, endsOn, endedOn } = input;
  const { id } = await tx.registration.create({
    data: {
      studentId,
      startsOn: day(startsOn),
      endsOn: day(endsOn),
      ...(endedOn && { endedOn: day(endedOn) }),
    },
  });
  return id;
}
async function newStudent({ tx }: Scene, fullName = "Sintético Avulso"): Promise<string> {
  const { id } = await tx.student.create({ data: { fullName, status: "ACTIVE" } });
  return id;
}
async function fee(
  { tx, payerId }: Scene,
  { registrationId, studentId }: { registrationId: string; studentId: string },
): Promise<void> {
  await tx.order.create({
    data: {
      kind: "ENROLLMENT_FEE",
      principalAmountCents: 5_000,
      startDate: day(DUE),
      dueDay: 10,
      installmentCount: 1,
      payerId,
      registrationId,
      beneficiaries: { create: { studentId } },
      installments: { create: { sequenceNumber: 1, amountCents: 5_000, dueDate: day(DUE) } },
    },
  });
}
type Options = Omit<Parameters<Scene["service"]["listEnrollments"]>[0], "page" | "now">;
const ids = async ({ service }: Scene, options: Options): Promise<string[]> => {
  const { rows } = await service.listEnrollments({ page: 1, now, ...options });
  return rows.map(({ id }) => id);
};

void test("an enrollment without a contract is on the list, with its charges", async () => {
  await scenario(base, async (scene) => {
    const studentId = await newStudent(scene);
    const id = await registration(scene, {
      studentId,
      startsOn: "2026-01-01",
      endsOn: "2027-01-01",
    });
    const { rows, total } = await scene.service.listEnrollments({ page: 1, now, studentId });
    assert.equal(total, 1);
    assert.deepEqual(
      rows.map((row) => [row.id, row.contractId, row.payer, row.startsOn, row.endsOn, row.status]),
      [[id, null, null, "2026-01-01", "2027-01-01", "SEM_SALDO"]],
    );
    assert.deepEqual(
      rows.map(({ enrollment }) => [enrollment?.agreed, enrollment?.classes]),
      [[false, []]],
    );

    await fee(scene, { registrationId: id, studentId });
    const late = await scene.service.listEnrollments({
      page: 1,
      now,
      studentId,
      status: "INADIMPLENTE",
    });
    assert.deepEqual(
      late.rows.map((row) => [row.id, row.status, row.overdueTodayCents, row.payer?.id]),
      [[id, "INADIMPLENTE", 5_000, scene.payerId]],
    );
    const { payerId } = scene;
    assert.deepEqual(await ids(scene, { payerId, missing: "CONTRACT" }), [id]);
    assert.deepEqual(await ids(scene, { query: "sintetico avulso", studentId }), [id]);
    assert.deepEqual(await ids(scene, { studentId, endsTo: "2025-12-31" }), []);
    assert.deepEqual(await ids(scene, { studentId, startsFrom: "2027-01-01" }), [id]);
    assert.deepEqual(await ids(scene, { studentId, status: "EM_DIA" }), []);
  });
});

void test("what is missing filters each enrollment, and a closed one waits for nothing", async () => {
  await scenario(base, async (scene) => {
    const { tx, contractId } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const waiting = await registration(scene, {
      studentId,
      startsOn: "2027-01-01",
      endsOn: "2027-06-30",
    });
    const closed = await registration(scene, {
      studentId,
      startsOn: "2024-01-01",
      endsOn: "2024-06-30",
      endedOn: "2024-03-01",
    });
    assert.deepEqual(await ids(scene, { studentId }), [waiting, contractId, closed]);
    assert.deepEqual(await ids(scene, { studentId, missing: "CONTRACT" }), [waiting]);
    const noClass = await ids(scene, { studentId, missing: "CLASS" });
    const page = await scene.service.studentLedger({ studentId, now });
    const expected = page.enrollments
      .filter(({ classes, endedOn }) => classes.length === 0 && !endedOn)
      .map((row) => row.contractId ?? row.id);
    assert.deepEqual(noClass.toSorted(), expected.toSorted());
    assert.ok(noClass.includes(waiting) && !noClass.includes(closed));
  });
});

void test("what was charged before the contract arrived is late with its enrollment", async () => {
  await scenario(base, async (scene) => {
    const { tx, contractId, service } = scene;
    const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const id = await registration(scene, {
      studentId,
      startsOn: base.term[0],
      endsOn: base.term[1],
    });
    await tx.contract.update({ where: { id: contractId }, data: { registrationId: id } });
    await fee(scene, { registrationId: id, studentId });
    const { rows } = await service.listEnrollments({
      page: 1,
      now,
      studentId,
      status: "INADIMPLENTE",
    });
    assert.deepEqual(
      rows.map((row) => [row.id, row.enrollment?.id, row.status, row.overdueTodayCents]),
      [[contractId, id, "INADIMPLENTE", 5_000]],
    );
    assert.deepEqual(await ids(scene, { studentId, status: "EM_DIA" }), []);
  });
});
