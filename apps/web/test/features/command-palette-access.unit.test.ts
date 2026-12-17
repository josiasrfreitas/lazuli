import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RouterOutputs } from "@lazuli/api";

import {
  contextCommands,
  entityCommands,
  pageCommands,
} from "../../src/features/command-palette/catalog.js";

const STUDENT_ID = "6f0e2a7c-1c1d-4d55-9a65-0a4bf8a9e001";
const STUDENT_PATH = `/alunos/${STUDENT_ID}`;
const lookup: RouterOutputs["commandSearch"]["lookup"] = {
  students: [{ id: STUDENT_ID, name: "Ana Souza", status: "ACTIVE", classes: [] }],
  teachers: [{ id: "teacher-1", name: "Bruno Lima" }],
  classes: [],
  leads: [],
};

function pageHrefs(role: Parameters<typeof pageCommands>[0]): string[] {
  return pageCommands(role).map((command) => command.href);
}

function studentDestinations(role: Parameters<typeof pageCommands>[0]): string[] {
  const student = entityCommands(lookup, role).find((command) => command.kind === "student");
  return (student?.actions ?? []).map((action) => action.href);
}

void describe("command palette by profile", () => {
  void it("offers ADMIN every page and student destination it offered before", () => {
    assert.deepEqual(pageHrefs("ADMIN"), [
      "/",
      "/analytics",
      "/analytics?modulo=financeiro",
      "/analytics?modulo=alunos",
      "/analytics?modulo=turmas",
      "/analytics?modulo=captacao",
      "/analytics?modulo=aula",
      "/alunos",
      "/professores",
      "/turmas",
      "/turmas/formacao",
      "/turmas/rematricula",
      "/aulas",
      "/estagios",
      "/colaboradores",
      "/interessados",
      "/contratos",
      "/recebiveis",
      "/despesas",
      "/parcelas-a-pagar",
      "/atividades",
      "/ajustes",
    ]);
    assert.deepEqual(studentDestinations("ADMIN"), [
      `${STUDENT_PATH}?secao=pedagogico`,
      `${STUDENT_PATH}?secao=financeiro`,
      `${STUDENT_PATH}?secao=pedagogico#acompanhamento`,
      `/recebiveis?aluno=${STUDENT_ID}`,
    ]);
    const teacher = entityCommands(lookup, "ADMIN").find((command) => command.kind === "teacher");
    assert.equal(teacher?.href, "/professores/teacher-1");
  });

  void it("keeps contracts and receivables for COORDINATOR and drops the other classes", () => {
    const pages = pageHrefs("COORDINATOR");
    for (const href of ["/contratos", "/recebiveis", "/alunos", "/professores"])
      assert.ok(pages.includes(href), href);
    // Dinheiro holds only totals of the school, so the palette leaves it out like the page.
    for (const href of [
      "/analytics?modulo=financeiro",
      "/despesas",
      "/parcelas-a-pagar",
      "/colaboradores",
      "/atividades",
    ])
      assert.equal(pages.includes(href), false, href);
    assert.deepEqual(studentDestinations("COORDINATOR"), studentDestinations("ADMIN"));
  });

  void it("offers SECRETARY no financial destination and opens teachers as the plain list", () => {
    const pages = pageHrefs("SECRETARY");
    assert.equal(
      pages.some((href) =>
        ["/contratos", "/recebiveis", "/analytics?modulo=financeiro"].includes(href),
      ),
      false,
    );
    assert.deepEqual(studentDestinations("SECRETARY"), [
      `${STUDENT_PATH}?secao=pedagogico`,
      `${STUDENT_PATH}?secao=pedagogico#acompanhamento`,
    ]);
    assert.deepEqual(
      contextCommands("SECRETARY", STUDENT_PATH).map((command) => command.href),
      studentDestinations("SECRETARY"),
    );
    const teacher = entityCommands(lookup, "SECRETARY").find(
      (command) => command.kind === "teacher",
    );
    assert.equal(teacher?.href, "/professores?busca=Bruno+Lima");
  });

  void it("gives the teaching profile no administrative page context", () => {
    assert.deepEqual(contextCommands("TEACHER", STUDENT_PATH), []);
  });
});

void it("still finds Ajustes for every profile after it left the navigation", () => {
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    const found = pageCommands(role).filter((command) => command.href === "/ajustes");
    assert.deepEqual(
      found.map((command) => command.title),
      ["Ajustes"],
      role,
    );
    assert.ok(found[0]?.keywords.includes("tema"));
  }
});

void it("opens the single Analytics and each section by its name", () => {
  const names = new Map(pageCommands("ADMIN").map((item) => [item.href, item.title]));
  assert.equal(names.get("/analytics"), "Analytics");
  assert.equal(names.get("/analytics?modulo=alunos"), "Análise de alunos");
  assert.equal(names.get("/analytics?modulo=captacao"), "Análise de captação");
  assert.equal(names.get("/analytics?modulo=financeiro"), "Analytics financeiro");
  for (const former of ["/pedagogico/analytics", "/comercial/analytics", "/financeiro"])
    assert.equal(names.has(former), false, former);
});
