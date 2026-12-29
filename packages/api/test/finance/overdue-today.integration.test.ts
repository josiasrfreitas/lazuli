import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { ledgerSummary } from "@lazuli/domain/student-ledger";
import {
  financialPendingStudentFacts,
  readOverdueContracts,
  readStudentLedgers,
  withDebtToday,
} from "../../src/finance/index.js";
import { scenario, type Scene } from "../support/restructure-scenario.js";

const DUE = "2025-12-10";
const ON = "2026-03-17";
const now = new Date(`${ON}T15:00:00Z`);
const term: [string, string] = ["2025-12-01", "2026-12-31"];
const contract = { interestPct: 2, discountPct: 10, term };
void after(() => db.$disconnect());

type Extra = { kind: "ENROLLMENT_FEE" | "OTHER"; cents: number; contractId?: string };

async function charge(
  { tx, payerId }: Scene,
  { kind, cents, contractId, studentId }: Extra & { studentId: string },
): Promise<void> {
  const dueDate = new Date(DUE);
  await tx.order.create({
    data: {
      kind,
      description: "Cobrança fictícia",
      principalAmountCents: cents,
      startDate: dueDate,
      dueDay: 10,
      ...(contractId ? { contractId } : { payerId, beneficiaries: { create: { studentId } } }),
      installments: { create: { sequenceNumber: 1, amountCents: cents, dueDate } },
    },
  });
}

/** The same student on every page that says "Vencido hoje". */
async function everywhere(scene: Scene): Promise<{
  studentId: string;
  page: number;
  students: number;
  pending: number;
  home: Awaited<ReturnType<typeof withDebtToday>>;
}> {
  const { tx, service, contractId } = scene;
  const { studentId } = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
  const studentIds = [studentId];
  const ledger = await service.studentLedger({ studentId, now });
  const [total] = await service.studentOverdueTotals({ studentIds, now });
  const facts = await financialPendingStudentFacts(tx, { kinds: ["overdue"], studentIds, now });
  const rows = await readOverdueContracts(tx, { now, studentIds });
  return {
    studentId,
    page: ledgerSummary(ledger, ON).late,
    students: total!.overdueCents,
    pending: facts.overdue.get(studentId)?.balanceCents ?? 0,
    home: await withDebtToday(tx, { rows, now }),
  };
}

void test("students, home and enrollments say the same as the student page, books and fee included", async () => {
  const lines: [string, number][] = [
    [DUE, 30_000],
    ["2026-02-10", 30_000],
    ["2026-12-10", 30_000],
  ];
  await scenario({ ...contract, lines }, async (scene) => {
    const { tx, service, contractId } = scene;
    await tx.contract.update({ where: { id: contractId }, data: { fixedLateFeeCents: 600 } });
    const { studentId } = await everywhere(scene);
    await charge(scene, { kind: "ENROLLMENT_FEE", cents: 5_000, contractId, studentId });
    await charge(scene, { kind: "OTHER", cents: 2_000, studentId });

    const { page, students, pending, home } = await everywhere(scene);
    assert.ok(page > 67_000, "the terms add to what the books hold");
    assert.equal(students, page);
    assert.equal(pending, page);
    assert.equal(
      home.reduce((sum, row) => sum + row.owedTodayCents, 0),
      page,
    );
    assert.equal(
      home.reduce((sum, row) => sum + row.balanceCents, 0),
      67_000,
    );
    const loose = home.find((row) => row.contractId === null);
    assert.equal(loose?.owedTodayCents, 2_000);

    const { rows } = await service.listContracts({ page: 1, studentId, now });
    assert.equal(rows[0]?.overdueTodayCents, page - 2_000);

    const [ledger] = await readStudentLedgers(tx, { studentIds: [studentId], now });
    const { id, start, end, endedOn, agreed, classes } = ledger!.enrollments.find(
      (row) => row.contractId === contractId,
    )!;
    const grouped = await service.listEnrollments({ page: 1, studentId, now });
    assert.equal(grouped.rows[0]?.overdueTodayCents, page - 2_000);
    const semesters = ledger!.details.semesters[id];
    assert.deepEqual(grouped.rows[0]?.enrollment, {
      id,
      start,
      end,
      endedOn,
      agreed,
      classes,
      semesters,
    });
  });
});

void test("a late fee alone puts the enrollment among the ones with something overdue", async () => {
  await scenario({ ...contract, lines: [["2026-12-10", 30_000]] }, async (scene) => {
    const { contractId, service } = scene;
    const { studentId } = await everywhere(scene);
    const filter = { page: 1, studentId, now } as const;
    const upToDate = await service.listContracts({ ...filter, status: "EM_DIA" });
    assert.equal(upToDate.total, 1);
    assert.equal(upToDate.rows[0]?.overdueTodayCents, 0);

    await charge(scene, { kind: "ENROLLMENT_FEE", cents: 5_000, contractId, studentId });
    for (const list of [service.listContracts, service.listEnrollments]) {
      const late = await list({ ...filter, status: "INADIMPLENTE" });
      assert.deepEqual(
        late.rows.map((row) => [row.id, row.status]),
        [[contractId, "INADIMPLENTE"]],
      );
      assert.ok(late.rows[0]!.overdueTodayCents! >= 5_000);
      const others = await list({ ...filter, status: "EM_DIA" });
      assert.equal(others.total, 0);
    }
  });
});

void test("an agreement says what is really left, with the late fee that nobody forgave", async () => {
  await scenario({ ...contract, lines: [[DUE, 30_002]] }, async (scene) => {
    const { tx, service, contractId, ids } = scene;
    const installmentId = ids[0]!;
    await tx.contract.update({ where: { id: contractId }, data: { fixedLateFeeCents: 500 } });
    const read = async (): Promise<{ late: number; left: number; without: number }> => {
      const { rows } = await service.treatmentInstallments(
        { installmentIds: [installmentId] },
        now,
      );
      const { balanceCents, chargesCents, agreedLateFeeCents } = rows[0]!;
      const { page } = await everywhere(scene);
      const left = balanceCents + agreedLateFeeCents;
      return { late: page, left, without: left - chargesCents };
    };
    const before = await read();
    assert.equal(before.left, before.late);
    const values = { rows: [{ installmentId, reductionCents: 0, forgiveCharges: true }] };
    const { version } = await service.previewTreatment(values, now);
    await service.confirmTreatment(
      { ...values, version, reason: "Combinado fictício", commandId: randomUUID() },
      { actorName: "Equipe", now },
    );
    const { late, left } = await read();
    assert.deepEqual([left, late], [before.without, before.without]);
  });
});
