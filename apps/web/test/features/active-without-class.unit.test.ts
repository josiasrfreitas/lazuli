import assert from "node:assert/strict";
import { test } from "node:test";
import { candidateLabel } from "../../src/features/classes/membership-fields";
import { classDestination } from "../../src/features/students/profile/no-class-notice";

const base = { studentId: "aluno", intake: true, today: "2026-03-10" };

void test("a student without a class is sent to where the class is chosen", () => {
  assert.equal(
    classDestination({ ...base, enrollments: [] }),
    "/alunos/aluno?secao=pedagogico&definirTurma=1",
  );
  assert.equal(classDestination({ ...base, intake: false, enrollments: [] }), "/turmas");
  const former = [{ current: false, entryDate: "2025-02-01" }];
  assert.equal(
    classDestination({ ...base, enrollments: former }),
    "/alunos/aluno?secao=financeiro&escolherTurma=1",
  );
  assert.equal(classDestination({ ...base, intake: false, enrollments: former }), "/turmas");
});

void test("a current or upcoming class needs no notice", () => {
  const current = [{ current: true, entryDate: "2026-02-01" }];
  const upcoming = [{ current: false, entryDate: "2026-04-01" }];
  assert.equal(classDestination({ ...base, enrollments: current }), null);
  assert.equal(classDestination({ ...base, enrollments: upcoming }), null);
});

void test("the class search names the status of who would be coming back", () => {
  const student = { id: "a", fullName: "Aluno Exemplo", phone: null };
  assert.equal(candidateLabel({ ...student, status: "ACTIVE" }), "Aluno Exemplo");
  assert.equal(candidateLabel({ ...student, status: "INTAKE" }), "Aluno Exemplo");
  assert.equal(candidateLabel({ ...student, status: "DROPPED" }), "Aluno Exemplo · Desistente");
});
