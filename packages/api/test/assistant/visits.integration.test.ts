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
  const result = await list.read({ interessado: list.token(id) });
  assert.equal(result.total, page.visits.length);
  assert.equal(result.rows[0]?.hora, page.visits[0]?.startTime);
  assert.equal(result.rows[0]?.turno, "tarde");
  assert.equal(result.rows[0]?.correcao, null);
  assert.equal(result.rows[0]?.situacao_cadastro, "WAITING");
});
