import { randomUUID } from "node:crypto";
import { createCaller } from "@lazuli/api";
import { timeStringToDate } from "../../src/classes/time.js";
import { commercialClass } from "./commercial-class.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import { subject } from "./subject.js";

void it("matches candidate visits and separates placement correction from the lead status", async (test) => {
  await ensureAdminUser();
  const { id } = await db.admissionCandidate.create({
    data: { fullName: "Visitante Sintética", phone: "11987651428", recordedById: ADMIN.id },
  });
  test.after(async () => {
    await db.entryVisit.deleteMany({ where: { candidateId: id } });
    await db.admissionCandidate.delete({ where: { id } });
  });
  await db.entryVisit.create({
    data: {
      candidateId: id,
      recordedById: ADMIN.id,
      kind: "PLACEMENT",
      format: "IN_PERSON",
      date: new Date("2082-01-01"),
      startTime: new Date("1970-01-01T12:00:00Z"),
      endTime: new Date("1970-01-01T13:00:00Z"),
    },
  });
  const list = subject({
    hidden: "professor",
    nome: "lista_visitas",
    paths: ["admissions.byId", "admissions.list", "classes.list"],
  });
  await list.check("observacoes", false);
  const page = await caller().admissions.byId({ id });
  const result = await list.read({ interessado: list.token(id, "INTERESSADO") });
  assert.equal(result.total, page.visits.length);
  assert.equal(result.rows[0]?.hora, page.visits[0]?.startTime);
  assert.equal(result.rows[0]?.turno, "tarde");
  assert.equal(result.rows[0]?.correcao, null);
  assert.equal(result.rows[0]?.situacao_cadastro, "WAITING");
});

void it("matches a rescheduled trial, its substitute and cancellation against the candidate record", async (test) => {
  await ensureAdminUser();
  const now = new Date("2071-02-01T12:00:00Z");
  const { classId, slotId, teacherId, substituteId, prefix } = await commercialClass(
    test,
    "trialvisit",
  );
  const admissions = createCaller({ db, now, staffUser: ADMIN }).admissions;
  const candidate = await db.admissionCandidate.create({
    data: { fullName: prefix + "Candidate", phone: "11987651888", recordedById: ADMIN.id },
  });
  const date = "2071-02-02";
  const meeting = { classId, scheduleSlotId: slotId };
  await admissions.schedule({
    id: randomUUID(),
    candidateId: candidate.id,
    date,
    meeting: { ...meeting, kind: "TRIAL", classSessionId: null },
  });
  await db.classSubstitution.create({
    data: { ...meeting, date: new Date(date), teacherId: substituteId, recordedById: ADMIN.id },
  });
  const times = { startTime: timeStringToDate("18:00"), endTime: timeStringToDate("19:00") };
  await db.classScheduleSlot.update({ where: { id: slotId }, data: times });
  const list = subject({
    now,
    nome: "lista_visitas",
    paths: ["admissions.byId", "admissions.list", "classes.list"],
  });
  const interessado = list.token(candidate.id, "INTERESSADO");
  const usual = await list.read({ interessado, professor: list.token(teacherId, "PROFESSOR") });
  assert.equal(usual.total, 0);
  for (const cancelled of [false, true]) {
    if (cancelled)
      await db.classSession.create({
        data: {
          ...meeting,
          ...times,
          date: new Date(date),
          status: "CANCELLED",
          cancelledAt: now,
          cancelledById: ADMIN.id,
          cancelReason: "cancelled",
        },
      });
    const {
      visits: [visit],
    } = await admissions.byId({ id: candidate.id });
    assert.ok(visit);
    const result = await list.read({
      interessado,
      ...(cancelled ? {} : { professor: list.token(substituteId, "PROFESSOR") }),
    });
    assert.equal(result.total, 1);
    const [row] = result.rows;
    assert.ok(row);
    assert.equal(row.hora, visit.startTime);
    assert.equal(row.fim, visit.endTime);
    assert.equal(row.reagendar, visit.needsReschedule);
    assert.equal(visit.needsReschedule, cancelled);
    if (!cancelled) {
      assert.equal(visit.teacherName, prefix + "Substitute");
      assert.equal(visit.teacherId, substituteId);
      assert.equal(row.professor, list.token(substituteId, "PROFESSOR"));
      assert.equal(row.hora, "18:00");
      assert.equal(row.turno, "noite");
    }
  }
});
