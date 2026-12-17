import { createCaller } from "@lazuli/api";
import { timeStringToDate } from "../../src/classes/time.js";
import { createStudentFor } from "../support/enrollment/fixtures.js";
import { commercialClass } from "./commercial-class.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import { readSource } from "../../src/assistant/sources/index.js";
import { permitted } from "../../src/assistant/sources/registry.js";
import { pending } from "../../src/assistant/sources/pending.js";
import { subject } from "./subject.js";

void it("matches home queues while restricting finance and teacher metrics", async (test) => {
  const student = await db.student.create({
    data: { fullName: "Pendência Sintética", status: "ACTIVE" },
  });
  test.after(async () => {
    await db.student.delete({ where: { id: student.id } });
  });
  const list = subject({
    hidden: "professor",
    nome: "lista_pendencias",
    paths: ["dashboard.pending", "classes.list"],
  });
  await list.check("detalhe", false);
  const page = await caller().dashboard.pending({ kind: "students" });
  const result = await list.read({ tipo: "students" });
  assert.equal(result.total, page.total);
  const filters = { aluno: list.token(student.id, "ALUNO") };
  const selected = await list.read(filters);
  assert.ok(selected.rows.some((row) => row.area === "finance"));
  const restricted = await list.read(filters, "SECRETARY");
  assert.ok(restricted.rows.some((row) => row.tipo === "students"));
  assert.ok(restricted.rows.every((row) => row.area !== "finance" && !("professor" in row)));
});

void it("keeps material and lesson links from the home queues for authorized filters", async (test) => {
  await ensureAdminUser();
  const now = new Date("2071-02-10T20:00:00Z");
  const { classId, slotId, stageId, teacherId, substituteId, prefix } = await commercialClass(
    test,
    "pendinglinks",
  );
  const dashboard = createCaller({ db, now, staffUser: ADMIN }).dashboard;
  const student = await createStudentFor({ prefix }, { suffix: "Student" });
  const start = new Date("2071-02-01");
  await db.enrollment.create({
    data: {
      classId,
      studentId: student.id,
      entryDate: start,
      progressRecords: { create: { stageId, startDate: start } },
    },
  });
  await db.stagePlan.create({
    data: {
      classId,
      stageId,
      plannedStartOn: start,
      plannedEndOn: new Date("2071-02-11"),
      createdById: ADMIN.id,
    },
  });
  const list = subject({
    now,
    hidden: "professor",
    nome: "lista_pendencias",
    paths: ["dashboard.pending", "classes.list"],
  });
  const materials = await dashboard.pending({ kind: "materials" });
  const expected = materials.items.filter((item) => item.id === student.id);
  assert.equal(expected.length, 1);
  const result = await list.read({ tipo: "materials", aluno: list.token(student.id, "ALUNO") });
  assert.equal(result.total, expected.length);
  assert.equal(result.rows[0]?.aluno, list.token(expected[0]!.id));
  const meeting = { classId, scheduleSlotId: slotId };
  for (const date of ["2071-02-02", "2071-02-09"]) {
    await db.classSession.create({
      data: {
        ...meeting,
        date: new Date(date),
        startTime: timeStringToDate("14:00"),
        endTime: timeStringToDate("15:00"),
      },
    });
  }
  await db.classSubstitution.create({
    data: {
      ...meeting,
      date: new Date("2071-02-09"),
      teacherId: substituteId,
      recordedById: ADMIN.id,
    },
  });
  const lessons = await dashboard.pending({ kind: "lessons", period: "all" });
  const filters = {
    tipo: "lessons",
    turma: list.token(classId, "TURMA"),
    dias_da_turma: "segunda",
  };
  for (const [id, name] of [
    [teacherId, "Teacher"],
    [substituteId, "Substitute"],
  ] as const) {
    const page = lessons.items.filter((item) => item.detail.includes(prefix + name));
    assert.equal(page.length, 1);
    const selected = await list.read({ ...filters, professor: list.token(id, "PROFESSOR") });
    assert.equal(selected.total, page.length);
    assert.equal(selected.rows[0]?.aula, list.token(page[0]!.id));
    assert.equal(selected.rows[0]?.turma, filters.turma);
    assert.equal(selected.rows[0]?.dias_da_turma, filters.dias_da_turma);
  }
  const restricted = await list.read(filters, "SECRETARY");
  assert.equal(restricted.total, 2);
  assert.ok(restricted.rows.every((row) => !("professor" in row)));
});

void it("denies hidden home queues before reporting an empty result or suggesting filters", async () => {
  const nome = pending.key;
  const list = subject({ nome, paths: [...pending.paths] });
  const session = list.session("SECRETARY");
  const columns = permitted(pending, { role: "SECRETARY", client: "chat", id: "fixture" }).columns;
  assert.ok(!columns.contrato);
  assert.ok(!columns.area?.acceptedValues?.includes("finance"));
  const hidden = ["contracts", "renewals", "materials"];
  for (const tipo of hidden) assert.ok(!columns.tipo?.acceptedValues?.includes(tipo));
  const de = "2999-12-31";
  for (const filtros of [
    { area: "finance" },
    { contrato: null },
    ...hidden.map((tipo) => ({ tipo })),
  ]) {
    const reply = await readSource(session, { nome, filtros: { ...filtros, de } });
    assert.deepEqual(reply, { status: "feedback", message: "Sem acesso." });
  }
  for (const field of ["area", "tipo"]) {
    const invalid = await readSource(session, { nome, filtros: { [field]: "invalid", de } });
    assert.equal(invalid.status, "feedback");
    assert.doesNotMatch(invalid.message, /contracts|materials|renewals|finance/u);
  }
  const empty = await list.read({ de }, "SECRETARY");
  assert.equal(empty.total, 0);
  assert.ok(!empty.columns.some((column) => column.name === "contrato"));
});
