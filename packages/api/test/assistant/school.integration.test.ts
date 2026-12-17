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
function session(
  role: "ADMIN" | "TEACHER" | "SECRETARY" = "ADMIN",
): Parameters<typeof readSource>[0] {
  const names = new Map([
    [fixture.studentId, { name: "Student", kind: "ALUNO" }],
    [harness.ns.otherTeacher.id, { name: "Teacher", kind: "PROFESSOR" }],
  ]);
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
});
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
