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
      "/pedagogico/analytics",
      "/alunos",
      "/professores",
      "/turmas",
      "/turmas/formacao",
      "/aulas",
      "/estagios",
      "/comercial/analytics",
      "/colaboradores",
      "/interessados",
      "/financeiro",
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
    for (const href of [
      "/financeiro",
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
      pages.some((href) => ["/contratos", "/recebiveis", "/financeiro"].includes(href)),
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

void it("distinguishes all four analytics destinations", () => {
  const names = new Map(pageCommands("ADMIN").map((item) => [item.href, item.title]));
  assert.equal(names.get("/analytics"), "Analytics · visão geral");
  assert.equal(names.get("/pedagogico/analytics"), "Analytics pedagógicos");
  assert.equal(names.get("/comercial/analytics"), "Analytics comercial");
  assert.equal(names.get("/financeiro"), "Analytics financeiro");
});
