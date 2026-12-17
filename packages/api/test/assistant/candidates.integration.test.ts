import assert from "node:assert/strict";
import { it } from "node:test";
import { db } from "@lazuli/db";
import { ADMIN, caller, ensureAdminUser } from "../support/finance-test-support.js";
import { Aliases, createAliasBook, directory } from "../../src/assistant/aliases.js";
import { candidates } from "../../src/assistant/sources/candidates.js";
import { subject } from "./subject.js";

void it("matches admissions and masks a candidate linked to a student as one person", async (test) => {
  await ensureAdminUser();
  const fullName = "Candidata Sintética";
  const student = await db.student.create({ data: { fullName } });
  test.after(async () => {
    await db.admissionCandidate.deleteMany({ where: { studentId: student.id } });
    await db.student.delete({ where: { id: student.id } });
  });
  const candidate = await db.admissionCandidate.create({
    data: {
      fullName,
      studentId: student.id,
      recordedById: ADMIN.id,
      phone: "11987651349",
      notes: "private",
      contactName: "Luciana Ferraz",
      createdAt: new Date("2082-01-01T02:00:00Z"),
    },
  });
  const people = new Aliases(createAliasBook(), await directory(db, [candidates]));
  assert.match(
    people.mask("interessada " + fullName),
    /Mesma pessoa nos papéis ALUNO_\d+, INTERESSADO_\d+/u,
  );
  assert.ok(!people.mask(fullName).includes(fullName));
  for (const name of ["luciana ferraz", "LUCIANA FERRAZ", "LuCiaNa FerRaz"]) {
    assert.match(
      people.mask("quais interessados têm contato com " + name + "?"),
      /^quais interessados têm contato com PESSOA_NAO_LOCALIZADA_\d+\?$/u,
    );
  }
  assert.match(
    people.mask("quais interessados têm contato de nome com Luciana Ferraz?"),
    /^quais interessados têm contato de nome com BUSCA_\d+\?$/u,
  );
  assert.match(
    people.mask("quando vem a interessada mariana ferraz?"),
    /^quando vem a interessada PESSOA_NAO_LOCALIZADA_\d+\?$/u,
  );
  assert.equal(people.mask("telefone 11 • 98765 • 4321?"), "telefone [contato não localizado]?");
  const list = subject({ nome: "lista_interessados", paths: ["admissions.list"] });
  await list.check("observacoes", false);
  const page = await caller().admissions.list({ search: fullName });
  const result = await list.read({
    interessado: list.token(candidate.id, "INTERESSADO"),
    de: "2081-12-31",
    ate: "2081-12-31",
  });
  assert.equal(result.total, page.total);
  assert.equal(result.rows[0]?.situacao, "WAITING");
  assert.equal(result.rows[0]?.matriculado, false);
});
