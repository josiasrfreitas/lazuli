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
const origin = new Date("2084-02-01");
const target = new Date("2085-02-01");
const before = new Date("2084-06-15T12:00:00Z");
const afterEntry = new Date("2085-03-01T12:00:00Z");
const classes = { internalCode: { startsWith: TEST_PREFIX } };
void after(async () => {
  await db.semesterPlacement.deleteMany({
    where: { recordedById: ADMIN.id, semester: { name: { startsWith: TEST_PREFIX } } },
  });
  await db.$transaction([
    db.pedagogicalProgress.deleteMany({ where: { enrollment: { class: classes } } }),
    db.enrollment.deleteMany({ where: { class: classes } }),
  ]);
  await db.stagePlan.deleteMany({ where: { class: classes } });
  const books = { stage: { internalCode: "FACTBOOK" } };
  await db.materialOrder.deleteMany({ where: books });
  const contract = { student: { fullName: { startsWith: TEST_PREFIX } } };
  await db.installment.deleteMany({ where: { order: { contract } } });
  await db.order.deleteMany({ where: { contract } });
  await db.contract.deleteMany({ where: contract });
  await db.payer.deleteMany({ where: { name: TEST_PREFIX + "Material" } });
  await cleanDashboardDatabase();
  await db.$disconnect();
});

async function setup(): Promise<void> {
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
  const cases = [
    ["Transferência", new Date("2084-07-01"), "TRANSFERRED"],
    ["Saída", new Date("2084-04-01"), "DROPPED"],
    ["Duas turmas", null, null],
    ["Repetição", null, null],
  ] as const;
  for (const [suffix, exitDate, reason] of cases) {
    const studentId = await seedStudent({ suffix, createdAt: origin });
    const source = await db.enrollment.create({
      data: {
        studentId,
        classId: first,
        entryDate: origin,
        exitDate,
        exitReason: reason,
        progressRecords: {
          create: {
            stageId: ids.stageId,
            startDate: origin,
            endDate: exitDate,
            endReason: reason,
          },
        },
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
      await db.enrollment.create({
        data: {
          studentId,
          classId: destination,
          entryDate: target,
          progressRecords: { create: { stageId: next.id, startDate: target } },
        },
      });
    }
    if (suffix === "Duas turmas") {
      await db.enrollment.create({
        data: {
          studentId,
          classId: second,
          entryDate: origin,
          exitDate: new Date("2084-07-01"),
          exitReason: "COMPLETED",
          progressRecords: {
            create: {
              stageId: stage.id,
              startDate: origin,
              endDate: new Date("2084-07-01"),
              endReason: "COMPLETED",
            },
          },
        },
      });
    }
  }
  const payer = await db.payer.create({ data: { name: TEST_PREFIX + "Material" } });
  const studentId = await seedStudent({ suffix: "Livro", createdAt: origin });
  await db.enrollment.create({
    data: {
      studentId,
      classId: first,
      entryDate: origin,
      progressRecords: { create: { stageId: stage.id, startDate: origin } },
    },
  });
  const contract = await db.contract.create({ data: { payerId: payer.id, studentId } });
  // Waiving a payment never cancels an acquisition in the coordination queue.
  const order = await db.order.create({
    data: {
      contractId: contract.id,
      kind: "MATERIAL",
      principalAmountCents: 10000,
      startDate: origin,
      dueDay: 10,
      installments: {
        create: {
          sequenceNumber: 1,
          amountCents: 10000,
          dueDate: new Date("2084-06-10"),
          waivedAt: before,
          waivedReason: "Bolsa",
        },
      },
    },
  });
  await db.materialOrder.create({
    data: {
      orderId: order.id,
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
}

void it("reconciles the single annual transition and the distinct pending queue for each role", async () => {
  await setup();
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
      await assert.rejects(retention, { code: "FORBIDDEN" });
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
      await assert.rejects(queue, { code: "FORBIDDEN" });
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
});
