import assert from "node:assert/strict";
import { after, it } from "node:test";
import { runDataset } from "@lazuli/api";
import { db } from "@lazuli/db";
import { staff } from "../support/catalog-probes.js";
import {
  ADMIN,
  TEACHER,
  TEST_PREFIX,
  caller,
  cleanDashboardDatabase,
  ensureDashboardUsers,
  seedClass,
  seedDashboardCatalog,
  seedStudent,
} from "../support/dashboard-test-support.js";
import {
  cleanInstallmentsTestData,
  createInstallmentOrder,
} from "../support/finance-installments-test-support.js";

const origin = new Date("2084-02-01");
const target = new Date("2085-02-01");
const before = new Date("2084-06-15T12:00:00Z");
const afterEntry = new Date("2085-03-01T12:00:00Z");
const classes = { internalCode: { startsWith: TEST_PREFIX } };
void after(async () => {
  await db.semesterPlacement.deleteMany({
    where: { recordedById: ADMIN.id, semester: { name: { startsWith: TEST_PREFIX } } },
  });
  await db.pedagogicalProgress.deleteMany({ where: { enrollment: { class: classes } } });
  await db.enrollment.deleteMany({ where: { class: classes } });
  await db.stagePlan.deleteMany({ where: { class: classes } });
  const books = { stage: { internalCode: "FACTBOOK" } };
  await db.materialOrder.deleteMany({ where: books });
  await cleanInstallmentsTestData();
  await cleanDashboardDatabase();
  await db.$disconnect();
});

async function setup(): Promise<string> {
  await ensureDashboardUsers();
  const ids = await seedDashboardCatalog();
  const stage = await db.stage.findUniqueOrThrow({ where: { id: ids.stageId } });
  const next = await db.stage.create({
    data: {
      trackId: stage.trackId,
      name: TEST_PREFIX + "Livro",
      internalCode: "FACTBOOK",
      sequence: 2,
    },
  });
  const period = await db.period.create({
    data: { name: TEST_PREFIX + "2085.1", startDate: target, endDate: new Date("2085-06-30") },
  });
  const first = await seedClass({ ...ids, teacherId: TEACHER.id, code: "Origem" });
  const second = await seedClass({ ...ids, teacherId: TEACHER.id, code: "Outra" });
  const destination = await seedClass({
    semesterId: period.id,
    stageId: next.id,
    teacherId: TEACHER.id,
    code: "Destino",
  });
  for (const classId of [first, second]) {
    await db.stagePlan.create({
      data: {
        classId,
        stageId: ids.stageId,
        plannedStartOn: origin,
        plannedEndOn: new Date("2084-06-30"),
        createdById: ADMIN.id,
      },
    });
  }
  for (const suffix of ["Transferência", "Saída", "Duas turmas", "Repetição"]) {
    const studentId = await seedStudent({ suffix, createdAt: origin });
    const source = await db.enrollment.create({
      data: {
        studentId,
        classId: first,
        entryDate: origin,
        ...(suffix === "Saída"
          ? { exitDate: new Date("2084-04-01"), exitReason: "DROPPED" as const }
          : {}),
        progressRecords: { create: { stageId: ids.stageId, startDate: origin } },
      },
      include: { progressRecords: true },
    });
    const repeat = suffix === "Repetição";
    await db.semesterPlacement.create({
      data: {
        semesterId: period.id,
        studentId,
        recordedById: ADMIN.id,
        mode: repeat ? "REPEAT" : "ADVANCE",
        sourceEnrollmentId: source.id,
        sourceProgressId: source.progressRecords[0]!.id,
        stageId: repeat ? stage.id : next.id,
        ...(suffix === "Saída" ? { declinedAt: before, declinedReason: "Saída" } : {}),
      },
    });
    if (suffix === "Transferência") {
      await db.enrollment.create({ data: { studentId, classId: destination, entryDate: target } });
    }
    if (suffix === "Duas turmas") {
      await db.enrollment.create({
        data: {
          studentId,
          classId: second,
          entryDate: origin,
          progressRecords: { create: { stageId: stage.id, startDate: origin } },
        },
      });
    }
  }
  const order = await createInstallmentOrder({ kind: "MATERIAL", dueDate: "2084-06-10" });
  const studentId = order.studentIds[0]!;
  await db.enrollment.create({
    data: {
      studentId,
      classId: first,
      entryDate: origin,
      progressRecords: { create: { stageId: stage.id, startDate: origin } },
    },
  });
  const contract = await db.contract.create({ data: { payerId: order.payerId, studentId } });
  await db.order.update({ where: { id: order.orderId }, data: { contractId: contract.id } });
  await db.materialOrder.create({
    data: {
      orderId: order.orderId,
      stageId: next.id,
      name: next.name,
      stageCode: next.internalCode,
      category: "ADULT",
      payment: "CASH",
      listPriceCents: 10000,
      cashDiscountPct: 0,
      quotedInstallments: 1,
      quotedInstallmentCents: 10000,
    },
  });
  // Waiving a payment never cancels an acquisition in the coordination queue.
  await db.installment.update({
    where: { id: order.installmentIds[0]! },
    data: { waivedAt: before, waivedReason: "Bolsa" },
  });
  return contract.id;
}

void it("reconciles the single annual transition and the distinct pending queue for each role", async () => {
  const contractId = await setup();
  try {
    for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
      const staffUser = staff(role);
      const session = { db, staffUser, client: "chat" } as const;
      const renewal = await runDataset(
        { ...session, now: afterEntry },
        {
          dataset: "recebiveis",
          measures: ["rematricula.alunos"],
          groupBy: ["semestre_alvo", "situacao_rematricula"],
        },
      );
      const material = await runDataset(
        { ...session, now: before },
        { dataset: "recebiveis", measures: ["material.alunos"], groupBy: ["situacao_material"] },
      );
      const retention = caller(staffUser, afterEntry).dashboard.schoolRetention({ year: 2085 });

      if (role === "TEACHER") {
        await assert.rejects(retention);
        assert.equal(renewal.status, "invalid");
      } else {
        const { renewal: screen } = await retention;
        assert.equal(renewal.status, "ok");
        const counts = Object.fromEntries(
          renewal.rows.map(
            (row) => [String(row.situacao_rematricula), row["rematricula.alunos"]] as const,
          ),
        );
        assert.deepEqual(screen, { eligible: 4, renewed: 1, declined: 1 });
        assert.deepEqual(counts, {
          Renovou: screen.renewed,
          "Não renovou": screen.declined,
          Pendente: 2,
        });
      }
      const queue = caller(staffUser, before).dashboard.pending({ kind: "materials" });
      if (role === "TEACHER" || role === "SECRETARY") {
        await assert.rejects(queue);
        assert.equal(material.status, "invalid");
      } else {
        const screen = await queue;
        assert.equal(screen.total, 2);
        assert.equal(material.status, "ok");
        assert.deepEqual(
          Object.fromEntries(
            material.rows.map((row) => [row.situacao_material, row["material.alunos"]]),
          ),
          { Pendente: screen.total, Comprado: 1, "Repete estágio": 1 },
        );
      }
    }
  } finally {
    await db.order.updateMany({ where: { contractId }, data: { contractId: null } });
    await db.contract.delete({ where: { id: contractId } });
  }
});
