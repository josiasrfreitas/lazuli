import { teacherAppointmentHours } from "../../src/teachers/appointment-hours.js";
import { teacherMonthlyHours } from "../../src/teachers/monthly-hours.js";
import { cancelScheduledAction } from "../../src/enrollment/scheduled.js";
import { closeEnrollment } from "../../src/enrollment/close.js";
import { gradeDuringEnrollment } from "../../src/teachers/metrics-grades.js";
import { completeGrades } from "../support/assessments.js";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db } from "@lazuli/db";
import { createHarness, defineNamespace } from "../support/attendance-test-support.js";
import { appointmentFixture } from "../support/appointment-fixtures.js";
import { readSource, sources } from "../../src/assistant/sources/index.js";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import type { Result } from "../../src/assistant/result.js";

const sessionDate = "2088-03-10";
const targetDate = "2088-04-01";
const harness = createHarness(
  defineNamespace({
    label: "assistantSchool",
    startDate: "2088-02-01",
    endDate: "2088-06-30",
    sessionDate,
    afterSessionDate: targetDate,
    adminId: randomUUID(),
    teacherId: randomUUID(),
    otherTeacherId: randomUUID(),
  }),
);
let fixture: Awaited<ReturnType<typeof appointmentFixture>>;
before(async () => {
  await harness.clean();
  fixture = await appointmentFixture(harness);
  await harness.caller(undefined, fixture.before).appointments.schedule(fixture.input);
});
after(async () => {
  const student = { fullName: { startsWith: harness.ns.prefix } };
  await db.pedagogicalProgress.deleteMany({ where: { enrollment: { student } } });
  await db.assessmentGrade.deleteMany({ where: { assessment: { student } } });
  await db.stageAssessment.deleteMany({ where: { student } });
  await harness.clean();
});
const book = createAliasBook();
const extraStudents = new Set<string>();
function session(
  role: "ADMIN" | "TEACHER" | "SECRETARY" = "ADMIN",
): Parameters<typeof readSource>[0] {
  const names = new Map<string, { name: string; kind: "ALUNO" | "PROFESSOR" }>([
    [fixture.studentId, { name: "Student", kind: "ALUNO" }],
    [harness.ns.otherTeacher.id, { name: "Teacher", kind: "PROFESSOR" }],
  ]);
  for (const id of extraStudents) names.set(id, { name: "Fixture", kind: "ALUNO" });
  return {
    db,
    requestId: "school",
    now: fixture.after,
    references: new Aliases(book, names),
    authorize: () =>
      Promise.resolve({
        actor: { id: harness.ns.admin.id, role, client: "chat" },
        paths: new Set(sources.flatMap((item) => item.paths)),
      }),
  };
}
type Filters = NonNullable<Parameters<typeof readSource>[1]["filtros"]>;
async function read(nome: string, filtros: Filters): Promise<Result> {
  const reply = await readSource(session(), { nome, filtros });
  assert.equal(reply.status, "ok");
  return reply.result;
}
async function check(nome: string, filters: Filters): Promise<Result> {
  const denied = await readSource(session("TEACHER"), { nome });
  assert.deepEqual(denied, { status: "feedback", message: "Sem acesso." });
  const invalid = await readSource(session(), {
    nome,
    filtros: { data: false },
  });
  assert.equal(invalid.status, "feedback");
  const empty = await read(nome, { de: "1890-01-01", ate: "1890-01-01" });
  assert.equal(empty.total, 0);
  return read(nome, filters);
}
void it("splits scheduled intervals exactly at their São Paulo end without assuming attendance", async () => {
  for (const nome of ["lista_carga", "lista_agendamentos", "lista_aulas"]) {
    for (const encerrado of [false, true]) {
      const now = new Date(targetDate + (encerrado ? "T19:00:00Z" : "T18:59:59Z"));
      const filtros = { de: targetDate, ate: targetDate, encerrado };
      const match = await readSource({ ...session(), now }, { nome, filtros });
      assert.equal(match.status, "ok", nome);
      assert.equal(match.result.total, 1, nome);
      assert.equal(match.result.rows[0]?.encerrado, encerrado);
      const other = await readSource(
        { ...session(), now },
        {
          nome,
          filtros: { ...filtros, encerrado: !encerrado },
        },
      );
      assert.equal(other.status, "ok");
      assert.equal(other.result.total, 0);
    }
  }
  const teacher = harness.ns.otherTeacher.id;
  const screen = await teacherMonthlyHours(db, { teacherIds: [teacher], now: fixture.after });
  assert.equal(screen.get(teacher)?.completedMinutes, 0);
  const ended = await read("lista_carga", { de: targetDate, ate: targetDate, encerrado: true });
  assert.equal(ended.rows[0]?.horas, 2);
});

void it("matches recorded classes and independent appointments on the teacher screen", async () => {
  const teacherId = harness.ns.otherTeacher.id;
  const input = { teacherIds: [teacherId], now: fixture.after };
  const filters = {
    de: targetDate,
    ate: "2088-04-30",
    professor: session().references.token(teacherId),
  };
  const before = await read("lista_carga", filters);
  assert.equal(before.rows[0]?.horas_sem_chamada_confirmada, 2);
  assert.equal(before.rows[0]?.horas_realizadas, 0);
  const record = await db.classSessionRecord.create({
    data: { classSessionId: fixture.targetId, teachingTeacherId: teacherId, snapshot: {} },
  });
  const appointmentId = randomUUID();
  try {
    const unconfirmed = await read("lista_carga", filters);
    assert.equal(unconfirmed.rows[0]?.horas_realizadas, 0);
    await db.classSession.update({
      where: { id: fixture.targetId },
      data: { attendanceConfirmedAt: fixture.after },
    });
    await db.pedagogicalAppointment.create({
      data: {
        id: appointmentId,
        teacherId,
        studentId: fixture.studentId,
        purpose: "REINFORCEMENT",
        format: "IN_PERSON",
        status: "ATTENDED",
        date: new Date(targetDate),
        startTime: new Date("1970-01-01T12:00Z"),
        endTime: new Date("1970-01-01T13:00Z"),
        performedMinutes: 30,
        performedContent: "Fixture",
        recordedAt: fixture.after,
        recordedById: harness.ns.admin.id,
      },
    });
    const classes = await teacherMonthlyHours(db, input);
    const appointments = await teacherAppointmentHours(db, input);
    const result = await read("lista_carga", filters);
    const minutes = result.rows.reduce((sum, row) => sum + Number(row.horas_realizadas) * 60, 0);
    assert.equal(minutes, 150);
    assert.equal(
      minutes,
      classes.get(teacherId)!.completedMinutes + appointments.get(teacherId)!.completedMinutes,
    );
    assert.ok(result.rows.every((row) => row.horas_sem_chamada_confirmada === 0));
  } finally {
    await db.pedagogicalAppointment.deleteMany({ where: { id: appointmentId } });
    await db.classSession.update({
      where: { id: fixture.targetId },
      data: { attendanceConfirmedAt: null },
    });
    await db.classSessionRecord.delete({ where: { id: record.id } });
  }
});
void it("reconciles reserved and available minutes with the absences screen", async () => {
  const screen = await harness
    .caller()
    .appointments.absences({ from: sessionDate, through: sessionDate, onlyOpen: false });
  const result = await check("lista_reposicoes", { de: sessionDate, ate: sessionDate });
  assert.equal(result.total, screen.total);
  assert.ok(screen.total > 0);
  const [actual] = result.rows;
  const [expected] = screen.rows;
  assert.ok(actual);
  assert.ok(expected);
  assert.equal(actual.minutos_agendados, expected.reserved);
  assert.equal(actual.minutos_livres, expected.available);
  assert.equal(actual.minutos_repostos, expected.compensated);
  assert.equal(actual.minutos_perdidos, expected.duration);
  assert.equal(actual.minutos_por_realizar, expected.duration);
  assert.equal(actual.compensada, false);
  assert.equal(actual.teve_agendamento, true);
  assert.equal(actual.com_presenca, false);
  assert.equal(actual.sem_chamada, true);
  const filtered = await read("lista_reposicoes", {
    aluno: session().references.token(fixture.studentId),
  });
  assert.equal(filtered.total, 1);
});
void it("matches the appointment screen and hides the teacher axis for the secretary", async () => {
  const screen = await harness
    .caller()
    .appointments.list({ from: targetDate, through: targetDate });
  const filters = { de: targetDate, ate: targetDate };
  const nome = "lista_agendamentos";
  const result = await check(nome, filters);
  assert.equal(result.total, screen.length);
  assert.ok(screen.length > 0);
  const aluno = session().references.token(fixture.studentId);
  const filtered = await read(nome, { ...filters, aluno });
  assert.equal(filtered.total, 1);
  const restricted = await readSource(session("SECRETARY"), { nome, filtros: filters });
  assert.equal(restricted.status, "ok");
  assert.equal(Object.hasOwn(restricted.result.rows[0]!, "professor"), false);
});
void it("matches one score per assessed phase and competence from the student screen", async () => {
  const caller = harness.caller(undefined, fixture.after);
  const progress = await db.pedagogicalProgress.findFirstOrThrow({
    where: { enrollmentId: fixture.enrollmentId },
  });
  await caller.assessments.save({
    progressId: progress.id,
    version: 0,
    grades: completeGrades().map((item) => ({ ...item, assessedOn: sessionDate })),
  });
  const screen = await caller.assessments.student({ studentId: fixture.studentId });
  const result = await check("lista_notas", {
    aluno: session().references.token(fixture.studentId),
    de: sessionDate,
    ate: sessionDate,
  });
  assert.equal(result.total, screen.flatMap((item) => item.grades).length);
  assert.ok(result.total > 0);
  assert.equal(new Set(result.rows.map((row) => row.avaliacao)).size, 1);
  await checkClassWeekday("lista_notas", result.total);
});
async function checkClassWeekday(nome: string, expected: number): Promise<void> {
  const slot = await db.classScheduleSlot.create({
    data: {
      classId: fixture.classId,
      weekday: "TUESDAY",
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T16:00Z"),
    },
  });
  try {
    const aluno = session().references.token(fixture.studentId);
    const tuesday = await read(nome, { aluno, dias_da_turma: "terça-feira" });
    assert.equal(tuesday.total, expected, nome);
    const sunday = await read(nome, { aluno, dias_da_turma: "domingo" });
    assert.equal(sunday.total, 0, nome);
  } finally {
    await db.classScheduleSlot.delete({ where: { id: slot.id } });
  }
}
void it("counts a class-linked makeup once in the teacher's clock time", async () => {
  const filters = {
    de: targetDate,
    ate: targetDate,
    professor: session().references.token(harness.ns.otherTeacher.id),
  };
  const nome = "lista_carga";
  const screen = await harness
    .caller()
    .appointments.list({ from: targetDate, through: targetDate });
  const result = await check(nome, filters);
  assert.equal(
    result.rows.reduce((sum, row) => sum + Number(row.atendimentos_durante_a_aula), 0),
    screen.length,
  );
  assert.equal(
    result.rows.reduce((sum, row) => sum + Number(row.horas), 0),
    2,
  );
  assert.equal(result.rows[0]?.horas_reposicao_fora_da_aula, 0);
  const denied = await readSource(session("SECRETARY"), { nome });
  assert.deepEqual(denied, { status: "feedback", message: "Sem acesso." });
});
void it("reconciles enrollment history without projecting the justification", async () => {
  const privateNote = "Internal note";
  await db.enrollmentAction.create({
    data: {
      enrollmentId: fixture.enrollmentId,
      kind: "ENTRY",
      status: "APPLIED",
      effectiveDate: harness.ns.sessionDate,
      recordedById: harness.ns.admin.id,
      justification: privateNote,
    },
  });
  const screen = await harness.caller().classes.actions({ id: fixture.classId });
  const result = await check("lista_movimentos", {
    aluno: session().references.token(fixture.studentId),
  });
  assert.equal(result.total, screen.total);
  assert.ok(result.total > 0);
  assert.ok(!JSON.stringify(result).includes(privateNote));
  await checkClassWeekday("lista_movimentos", result.total);
});
void it("matches calendar starts in school time without exposing event titles", async () => {
  const title = "Internal event";
  const event = await db.academicEvent.create({
    data: {
      title,
      startsAt: new Date("2088-03-11T01:00:00Z"),
      endsAt: new Date("2088-03-11T04:00:00Z"),
    },
  });
  try {
    const year = 2088;
    const screen = await harness.caller().calendar.academic.year({ year });
    const result = await check("lista_calendario", { de: "2088-01-01", ate: "2088-12-31" });
    const periods = screen.periods.filter((row) => row.startDate.getUTCFullYear() === year);
    assert.equal(
      result.total,
      periods.length +
        screen.closedDays.length +
        screen.events.length +
        screen.interruptions.length,
    );
    const filtered = await read("lista_calendario", {
      de: sessionDate,
      ate: sessionDate,
      tipo: "evento",
    });
    assert.equal(filtered.total, 1);
    assert.equal(filtered.rows[0]?.fim, "2088-03-11");
    assert.ok(!JSON.stringify(result).includes(title));
  } finally {
    await db.academicEvent.delete({ where: { id: event.id } });
  }
});

async function plannedApril(): Promise<number> {
  const teacher = harness.ns.otherTeacher.id;
  const totals = await teacherMonthlyHours(db, { teacherIds: [teacher], now: fixture.after });
  const result = await read("lista_carga", {
    de: targetDate,
    ate: "2088-04-30",
    professor: session().references.token(teacher),
  });
  const minutes = result.rows.reduce((sum, row) => sum + Number(row.horas) * 60, 0);
  assert.equal(minutes, totals.get(teacher)?.plannedMinutes);
  return minutes;
}
void it("counts weekly slots without stored sessions and excludes closed days without attendance", async () => {
  const slot = await db.classScheduleSlot.create({
    data: {
      classId: fixture.targetClassId,
      weekday: "TUESDAY",
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T16:00Z"),
    },
  });
  try {
    const planned = await plannedApril();
    assert.ok(planned > 120);
    const closed = await db.schoolClosedDay.create({
      data: { date: new Date(targetDate), reason: "Fixture" },
    });
    try {
      assert.equal(await plannedApril(), planned - 120);
    } finally {
      await db.schoolClosedDay.delete({ where: { id: closed.id } });
    }
  } finally {
    await db.classScheduleSlot.delete({ where: { id: slot.id } });
  }
});
void it("counts a materialized weekly meeting exactly once on its slot date", async () => {
  const date = "2088-04-06";
  const slot = await db.classScheduleSlot.create({
    data: {
      classId: fixture.targetClassId,
      weekday: "TUESDAY",
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T16:00Z"),
    },
  });
  try {
    const filters = {
      de: date,
      ate: date,
      professor: session().references.token(harness.ns.otherTeacher.id),
    };
    const projected = await read("lista_carga", filters);
    assert.equal(projected.total, 1);
    const meeting = await db.classSession.create({
      data: {
        classId: slot.classId,
        scheduleSlotId: slot.id,
        date: new Date(date),
        startTime: slot.startTime,
        endTime: slot.endTime,
      },
    });
    try {
      const actual = await read("lista_carga", filters);
      assert.equal(actual.total, 1);
      assert.equal(actual.rows[0]?.horas_turma, 2);
    } finally {
      await db.classSession.delete({ where: { id: meeting.id } });
    }
  } finally {
    await db.classScheduleSlot.delete({ where: { id: slot.id } });
  }
});
void it("preserves the appointment but adds no teaching time for a cancelled destination", async () => {
  const where = { id: fixture.targetId };
  await db.classSession.update({
    where,
    data: { status: "CANCELLED", cancelReason: "Fixture", cancelledAt: fixture.before },
  });
  try {
    const visits = await read("lista_agendamentos", { de: targetDate, ate: targetDate });
    assert.equal(visits.rows[0]?.destino_cancelado, true);
    assert.equal(visits.rows[0]?.situacao, "SCHEDULED");
    assert.equal(await plannedApril(), 0);
  } finally {
    await db.classSession.update({
      where,
      data: { status: "SCHEDULED", cancelReason: null, cancelledAt: null },
    });
  }
});
const future = new Date("2088-04-15");
async function cancelAction(
  enrollmentId: string,
  kind: "ENTRY" | "RETURN" | "PAUSE",
): Promise<void> {
  const action = await db.enrollmentAction.create({
    data: {
      enrollmentId,
      kind,
      status: "SCHEDULED",
      effectiveDate: future,
      recordedById: harness.ns.admin.id,
    },
  });
  await db.$transaction((database) =>
    cancelScheduledAction({
      database,
      actionId: action.id,
      staffUserId: harness.ns.admin.id,
      now: fixture.before,
    }),
  );
}
void it("keeps cancelled entries and returns in the same history as the class screen", async () => {
  for (const kind of ["ENTRY", "RETURN"] as const) {
    const enrollment = await harness.enrollStudent({
      classId: fixture.targetClassId,
      stageId: fixture.stageId,
      suffix: kind,
      entryDate: future,
    });
    await cancelAction(enrollment.enrollmentId, kind);
  }
  const screen = await harness.caller().classes.actions({ id: fixture.targetClassId });
  const result = await read("lista_movimentos", {
    situacao: "CANCELLED",
    turma: session().references.token(fixture.targetClassId),
  });
  assert.equal(result.total, screen.total);
  assert.deepEqual(result.rows.map((row) => row.tipo).toSorted(), ["ENTRY", "RETURN"]);
});
void it("attributes a same-day withdrawal only to the applied exit", async () => {
  const { enrollmentId } = await harness.enrollStudent({
    classId: fixture.classId,
    stageId: fixture.stageId,
    suffix: "Closure",
    entryDate: future,
  });
  await db.enrollmentAction.create({
    data: {
      enrollmentId,
      kind: "ENTRY",
      status: "APPLIED",
      effectiveDate: future,
      recordedById: harness.ns.admin.id,
    },
  });
  await cancelAction(enrollmentId, "PAUSE");
  await db.$transaction((database) =>
    closeEnrollment({
      database,
      enrollmentId,
      reason: "DROPPED",
      staffUserId: harness.ns.admin.id,
      now: new Date("2088-04-15T16:00Z"),
    }),
  );
  const filters = { matricula: session().references.token(enrollmentId) };
  const result = await read("lista_movimentos", filters);
  assert.deepEqual(Object.fromEntries(result.rows.map((row) => [row.tipo, row.motivo])), {
    ENTRY: null,
    PAUSE: null,
    EXIT: "DROPPED",
  });
  const dropped = await read("lista_movimentos", { ...filters, motivo: "DROPPED" });
  assert.equal(dropped.total, 1);
});
void it("keeps exam history but releases the class on the exclusive exit day", async () => {
  const { enrollmentId, studentId } = await harness.enrollStudent({
    classId: fixture.classId,
    stageId: fixture.stageId,
    suffix: "Grades",
  });
  extraStudents.add(studentId);
  const progress = await db.pedagogicalProgress.findFirstOrThrow({ where: { enrollmentId } });
  const caller = harness.caller(undefined, fixture.after);
  const exit = "2088-03-11";
  await caller.assessments.save({
    progressId: progress.id,
    version: 0,
    grades: completeGrades().map((item) => ({
      ...item,
      assessedOn: item.phase === "BLOCK_ONE" ? sessionDate : exit,
    })),
  });
  await db.$transaction((database) =>
    closeEnrollment({
      database,
      enrollmentId,
      reason: "DROPPED",
      staffUserId: harness.ns.admin.id,
      now: new Date(exit + "T16:00Z"),
    }),
  );
  const enrollment = await db.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    include: { class: { include: { semester: true } }, progressRecords: true },
  });
  const [closed] = enrollment.progressRecords;
  assert.ok(closed);
  const result = await read("lista_notas", { aluno: session().references.token(studentId) });
  assert.equal(result.total, completeGrades().length);
  for (const day of [sessionDate, exit]) {
    const eligible = gradeDuringEnrollment(new Date(day), {
      semesterStart: enrollment.class.semester.startDate,
      enrollment,
      progress: closed,
    });
    const rows = result.rows.filter((row) => row.data === day);
    assert.ok(rows.length > 0);
    assert.equal(eligible, day === sessionDate);
    assert.ok(rows.every((row) => (row.turma !== null) === eligible));
  }
});
