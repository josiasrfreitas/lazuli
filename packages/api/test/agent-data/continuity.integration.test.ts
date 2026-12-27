import assert from "node:assert/strict";
import { after, it } from "node:test";
import { runDataset } from "@lazuli/api";
import { db } from "@lazuli/db";
import { sql } from "kysely";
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
  await db.enrollmentAction.deleteMany({ where: { enrollment: { class: classes } } });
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
  const transferred = await seedClass({
    ...ids,
    stageId: next.id,
    teacherId: TEACHER.id,
    code: "Transferida",
  });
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
    ["Transferência", new Date("2084-06-20"), "TRANSFERRED"],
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
        ...(suffix === "Duas turmas" ? { declinedAt: before, declinedReason: "Saída" } : {}),
      },
    });
    if (suffix === "Transferência") {
      await db.enrollment.create({
        data: {
          studentId,
          classId: transferred,
          entryDate: exitDate,
          exitDate: new Date("2084-07-01"),
          exitReason: "COMPLETED",
          progressRecords: {
            create: {
              stageId: next.id,
              startDate: exitDate,
              endDate: new Date("2084-07-01"),
              endReason: "COMPLETED",
            },
          },
        },
      });
      await db.semesterPlacement.updateMany({ where: { studentId }, data: { deletedAt: before } });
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
          exitDate: new Date("2084-07-01"),
          exitReason: "COMPLETED",
          entryDate: origin,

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
  const payer = await db.payer.create({
    select: { id: true },
    data: { name: TEST_PREFIX + "Material" },
  });
  const studentId = await seedStudent({ suffix: "Livro", createdAt: origin });
  await db.enrollment.create({
    data: {
      studentId,
      classId: first,
      entryDate: origin,
      progressRecords: { create: { stageId: stage.id, startDate: origin } },
    },
  });
  const contract = await db.contract.create({
    data: { payerId: payer.id, studentId, endsOn: new Date("2084-05-01") },
  });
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
  const baseline = await caller(staff("ADMIN"), before).dashboard.pending({ kind: "materials" });
  await setup();
  await comparePrivateCopies();
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const staffUser = staff(role);
    const session = { db, staffUser, client: "chat" } as const;
    const renewal = await runDataset(
      { ...session, now: afterEntry },
      {
        dataset: "recebiveis",
        measures: ["rematricula.alunos"],
        period: { from: "2085-02", to: "2085-03" },
        groupBy: [
          "campanha",
          "situacao_rematricula",
          "turma",
          "estagio",
          "contrato_vence_na_virada",
        ],
      },
    );
    const material = await runDataset(
      { ...session, now: before },
      {
        dataset: "recebiveis",
        measures: ["material.alunos"],
        groupBy: ["semestre", "situacao_material"],
      },
    );
    const retention = caller(staffUser, afterEntry).dashboard.schoolRetention({ year: 2085 });

    if (role === "TEACHER") {
      await assert.rejects(retention, { code: "FORBIDDEN" });
      assert.equal(renewal.status, "invalid");
    } else {
      const { renewal: screen } = await retention;
      assert.equal(renewal.status, "ok");
      // The annual screen requires a live proposal and includes the mid-term departure.
      assert.deepEqual(screen, { eligible: 3, enrolled: 0, declined: 1 });
      assert.deepEqual(
        renewal.rows
          .map((row) => [
            row.turma,
            row.estagio,
            row.situacao_rematricula,
            row.contrato_vence_na_virada,
            row["rematricula.alunos"],
          ])
          .toSorted(),
        [
          [TEST_PREFIX + "Portal Transferida", "FACTBOOK", "Confirmou", "Não", 1],
          [TEST_PREFIX + "Portal Origem", "GRE64DASH", "Pendente", "Não", 1],
          [TEST_PREFIX + "Portal Origem", "GRE64DASH", "Pendente", "Sim", 1],
          ["Várias turmas", "GRE64DASH", "Não continua", "Não", 1],
        ].toSorted(),
      );
    }
    const queue = caller(staffUser, before).dashboard.pending({ kind: "materials" });
    if (role === "TEACHER" || role === "SECRETARY") {
      await assert.rejects(queue, { code: "FORBIDDEN" });
      assert.equal(material.status, "invalid");
    } else {
      const screen = await queue;

      assert.equal(material.status, "ok");
      assert.equal(screen.total - baseline.total, 2);
      assert.deepEqual(
        Object.fromEntries(
          material.rows
            .filter((row) => row.semestre === TEST_PREFIX + "2084.1")
            .map((row) => [row.situacao_material, row["material.alunos"]]),
        ),
        { Pendente: screen.total - baseline.total, Comprado: 1, "Repete estágio": 1 },
      );
    }
  }

  await addParallelStage();
  // A live refusal tied to the old class must not override a valid entry or pin its origin.
  await db.semesterPlacement.updateMany({
    where: {
      semester: { name: TEST_PREFIX + "2085.1" },
      sourceEnrollment: { exitReason: "TRANSFERRED" },
    },
    data: { deletedAt: null, declinedAt: afterEntry, declinedReason: "Recusa" },
  });
  const transfer = await runDataset(
    { db, staffUser: staff("ADMIN"), client: "chat", now: afterEntry },
    {
      dataset: "recebiveis",
      measures: ["rematricula.alunos"],
      period: { from: "2085-02", to: "2085-03" },
      groupBy: ["turma", "estagio", "situacao_rematricula"],
    },
  );
  assert.equal(transfer.status, "ok");
  assert.ok(
    transfer.rows.some(
      (row) =>
        row.turma === TEST_PREFIX + "Portal Transferida" &&
        row.estagio === "FACTBOOK" &&
        row.situacao_rematricula === "Confirmou" &&
        row["rematricula.alunos"] === 1,
    ),
  );

  assert.ok(
    transfer.rows.some(
      (row) =>
        row.turma === "Várias turmas" &&
        row.estagio === "Vários estágios" &&
        row.situacao_rematricula === "Não continua" &&
        row["rematricula.alunos"] === 1,
    ),
  );

  const placement = await db.semesterPlacement.findFirstOrThrow({
    where: {
      semester: { name: TEST_PREFIX + "2085.1" },
      sourceEnrollment: { exitReason: null },
      mode: "REPEAT",
    },
  });
  const book = await db.enrollment.findFirstOrThrow({
    where: { class: classes, student: { contracts: { some: { endsOn: new Date("2084-05-01") } } } },
  });
  await db.semesterPlacement.update({
    where: { id: placement.id },
    data: {
      publishedAt: before,
      publishedById: ADMIN.id,
      enrollmentId: placement.sourceEnrollmentId,
    },
  });
  await db.enrollmentAction.create({
    data: {
      enrollmentId: book.id,
      recordedById: ADMIN.id,
      kind: "EXIT",
      status: "SCHEDULED",
      exitReason: "DROPPED",
      effectiveDate: new Date("2084-07-01"),
      createdAt: before,
    },
  });
  const confirmed = await runDataset(
    { db, staffUser: staff("ADMIN"), client: "chat", now: before },
    {
      dataset: "recebiveis",
      measures: ["rematricula.alunos"],
      period: { from: "2085-02", to: "2085-03" },
      groupBy: ["situacao_rematricula"],
    },
  );
  assert.equal(confirmed.status, "ok");
  assert.deepEqual(
    Object.fromEntries(
      confirmed.rows.map((row) => [row.situacao_rematricula, row["rematricula.alunos"]]),
    ),
    { Confirmou: 1, "Não continua": 2, Pendente: 1 },
  );
  const pending = await runDataset(
    { db, staffUser: staff("ADMIN"), client: "chat", now: before },
    {
      dataset: "recebiveis",
      measures: ["rematricula.alunos"],
      period: { from: "2085-02", to: "2085-03" },
      groupBy: [],
      filters: [{ column: "situacao_rematricula", operator: "eq", value: "Pendente" }],
    },
  );
  assert.equal(pending.status, "ok");
  assert.deepEqual(pending.rows, [{ "rematricula.alunos": 1 }]);
  await publishWithoutContract(placement.id);
  const api = caller(ADMIN, before);
  const summary = await api.dashboard.reenrollment();
  assert.deepEqual(summary.totals, { confirmed: 1, notContinuing: 2, pending: 1, total: 4 });
  const distribution = (groups: typeof summary.byStage): Record<string, typeof summary.totals> =>
    Object.fromEntries(
      groups.map(({ label, confirmed, pending, notContinuing, total }) => [
        label,
        { confirmed, pending, notContinuing, total },
      ]),
    );
  const original = { confirmed: 1, pending: 0, notContinuing: 1, total: 2 };
  const transferred = { confirmed: 0, pending: 1, notContinuing: 0, total: 1 };
  const multiple = { confirmed: 0, pending: 0, notContinuing: 1, total: 1 };
  assert.deepEqual(distribution(summary.byStage), {
    [TEST_PREFIX + "Stage"]: original,
    [TEST_PREFIX + "Livro"]: transferred,
    "Vários estágios": multiple,
  });
  assert.deepEqual(distribution(summary.byClass), {
    [TEST_PREFIX + "Portal Origem"]: original,
    [TEST_PREFIX + "Portal Transferida"]: transferred,
    "Várias turmas": multiple,
  });
  const list = await api.students.list({ pendingReenrollment: true });
  assert.equal(list.total, summary.totals.pending);
  const active = await api.dashboard.activeStudents();
  assert.equal(active.through, "2084-06-15");
  assert.equal(active.closed.length, 11);
  assert.equal(active.closed.at(-1)?.active, 4);
  assert.equal(active.current.active, 4);
});

type Standing = { campaign: string; board: string | undefined; enrolled: number };

/** The same person in the campaign, on the formation board and in the annual count. */
async function standing(placement: { studentId: string; semesterId: string }): Promise<Standing> {
  const { studentId, semesterId } = placement;
  const { rematricula } = await import("../../src/agent-data/index.js");
  const source = rematricula.source({
    today: "2085-03-01",
    db: db.$kysely,
    request: { filters: [], groupBy: [] },
  });
  const { rows } = await sql<{ status: string }>`
    select event.situacao_rematricula status from ${source}
    where event.student_id=${studentId}::uuid and event.id=${semesterId}::uuid
  `.execute(db.$kysely);
  const api = caller(ADMIN, afterEntry);
  const [board, annual] = await Promise.all([
    api.semesterOrganization.detail({ semesterId }),
    api.dashboard.schoolRetention({ year: 2085 }),
  ]);
  return {
    campaign: rows[0]?.status ?? "",
    board: board.placements.find((row) => row.studentId === studentId)?.confirmation,
    enrolled: annual.renewal.enrolled,
  };
}

/**
 * Taking the place is not a renewal: it confirms when a contract covers the entry, whatever class
 * the student is in by then. The annual count is about seats, so it counts them from the start.
 */
async function publishWithoutContract(id: string): Promise<void> {
  const placement = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
  const { studentId } = placement;
  const room = await db.class.findFirstOrThrow({
    where: { internalCode: TEST_PREFIX + "Destino" },
  });
  const enter = (entryDate: Date, exitDate: Date | null): Promise<{ id: string }> =>
    db.enrollment.create({
      data: {
        studentId,
        classId: room.id,
        entryDate,
        exitDate,
        exitReason: exitDate ? "TRANSFERRED" : null,
        progressRecords: {
          create: {
            stageId: room.sharedStageId!,
            startDate: entryDate,
            endDate: exitDate,
            endReason: exitDate ? "TRANSFERRED" : null,
          },
        },
      },
      select: { id: true },
    });
  const moved = new Date("2085-02-15");
  const { enrolled } = await standing(placement);
  assert.equal(enrolled, 1);
  // Publishing closes the enrollment they come from.
  const leave = async (on: Date | null): Promise<void> => {
    const reason = on ? ("TRANSFERRED" as const) : null;
    const enrollmentId = placement.sourceEnrollmentId!;
    const progress = db.pedagogicalProgress.updateMany({
      where: { enrollmentId },
      data: { endDate: on, endReason: reason },
    });
    const enrollment = db.enrollment.update({
      where: { id: enrollmentId },
      data: { exitDate: on, exitReason: reason },
    });
    // The progress never reaches past its enrollment, closing or opening again.
    if (on) await db.$transaction([progress, enrollment]);
    else await db.$transaction([enrollment, progress]);
  };
  await leave(target);
  const first = await enter(target, moved);
  await db.semesterPlacement.update({
    where: { id },
    data: { enrollmentId: first.id, publishedEvidence: { contractStatus: "MISSING" } },
  });
  const waiting = { campaign: "Pendente", board: "PENDING", enrolled: 2 };
  assert.deepEqual(await standing(placement), waiting);
  // The class they move to has no proposal of its own.
  const second = await enter(moved, null);
  assert.deepEqual(await standing(placement), waiting);

  const { payerId } = await db.contract.findFirstOrThrow({
    where: { student: { fullName: TEST_PREFIX + "Livro" } },
  });
  const contract = await db.contract.create({ data: { payerId, studentId } });
  const signed = async (startsOn: string, endsOn: string): Promise<Standing> => {
    const data = { startsOn: new Date(startsOn), endsOn: new Date(endsOn) };
    await db.contract.update({ where: { id: contract.id }, data });
    return standing(placement);
  };
  assert.deepEqual(await signed("2085-05-01", "2085-12-01"), waiting, "starts after the entry");
  assert.deepEqual(await signed("2084-02-01", "2085-01-31"), waiting, "ends before the entry");
  assert.deepEqual(await signed("2085-02-01", "2085-12-01"), {
    campaign: "Confirmou",
    board: "CONFIRMED",
    enrolled: 2,
  });

  await db.contract.delete({ where: { id: contract.id } });
  await db.semesterPlacement.update({
    where: { id },
    data: {
      enrollmentId: placement.enrollmentId,
      publishedEvidence: { contractStatus: "COVERED" },
    },
  });
  const entries = { in: [first.id, second.id] };
  await db.$transaction([
    db.pedagogicalProgress.deleteMany({ where: { enrollmentId: entries } }),
    db.enrollment.deleteMany({ where: { id: entries } }),
  ]);
  await leave(null);
}

async function comparePrivateCopies(): Promise<void> {
  const student = await db.student.findFirstOrThrow({
    where: { fullName: TEST_PREFIX + "Duas turmas" },
    select: { id: true, fullName: true, notes: true },
  });
  const where = { id: student.id };
  const first = await continuityViews();
  try {
    await db.student.update({
      where,
      data: { fullName: TEST_PREFIX + "Outra identidade", notes: "Observação privada" },
    });
    assert.equal(await continuityViews(), first);
  } finally {
    await db.student.update({ where, data: { fullName: student.fullName, notes: student.notes } });
  }
}

async function continuityViews(): Promise<string> {
  const views = [];
  for (const [measure, axis, now] of [
    ["rematricula.alunos", "situacao_rematricula", afterEntry],
    ["material.alunos", "situacao_material", before],
  ] as const) {
    const session = { db, staffUser: staff("ADMIN"), client: "chat", now } as const;
    const query = { dataset: "recebiveis", measures: [measure] };
    const groups = await runDataset(session, { ...query, groupBy: [axis] });
    const people = await runDataset(session, { ...query, groupBy: ["aluno"] });
    assert.equal(groups.status, "ok");
    assert.equal(people.status, "ok");
    assert.ok(groups.rows.length > 0);
    assert.deepEqual(groups.model.rows, groups.rows);
    assert.equal(people.model.rows, undefined);
    views.push(groups.model, people.model);
  }
  return JSON.stringify(views);
}

async function addParallelStage(): Promise<void> {
  const existing = await db.enrollment.findFirstOrThrow({
    where: {
      student: { fullName: TEST_PREFIX + "Duas turmas" },
      class: { internalCode: TEST_PREFIX + "Origem" },
    },
    include: { class: { include: { sharedStage: { include: { track: true } } } } },
  });
  const stage = await db.stage.create({
    data: {
      track: {
        create: {
          productLineId: existing.class.sharedStage!.track.productLineId,
          name: TEST_PREFIX + "Parallel",
          status: "ACTIVE",
        },
      },
      name: TEST_PREFIX + "Parallel",
      internalCode: "FACTPAR",
      sequence: 1,
    },
  });
  const classId = await seedClass({
    code: "Parallel",
    teacherId: TEACHER.id,
    semesterId: existing.class.semesterId,
    stageId: stage.id,
  });
  await db.enrollment.create({
    data: {
      studentId: existing.studentId,
      classId,
      entryDate: origin,
      progressRecords: { create: { stageId: stage.id, startDate: origin } },
    },
  });
}
