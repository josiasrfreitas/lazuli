import { test } from "node:test";
import assert from "node:assert/strict";
import { conflitos } from "./conflitos.js";
test("exclui a aula do aluno, colisão parcial e atendimento, mantendo a aula seguinte", () => {
  const base = { data: "2026-12-17", hora: "14:00", fim: "15:00", turma: "X" };
  const destinations = [
    base,
    { ...base, hora: "15:00", fim: "16:00" },
    { ...base, hora: "16:00", fim: "17:00" },
  ];
  const lessons = [{ ...base, turma: "Y", hora: "13:30", fim: "14:30" }];
  const students = [
    { aluno: "A", turma: "Y", entrada: "2026-10-10" },
    { aluno: "B", turma: "X", entrada: "2026-10-10" },
  ];
  const appointments = [{ ...base, aluno: "A", hora: "16:15", fim: "16:30" }];
  assert.deepEqual(
    conflitos(destinations, lessons, students, appointments, "A").map((r) => r.hora),
    ["15:00"],
  );
  assert.equal(conflitos(destinations, lessons, students, appointments, "B").length, 0);
  assert.equal(
    conflitos(destinations, lessons, students, appointments)[0]!.turmas_em_conflito,
    "Y,X",
  );
});
