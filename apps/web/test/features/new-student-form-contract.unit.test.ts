/**
 * Form contract of the "Novo aluno" step Dados — the rules from
 * docs/frontend/forms.md that a design review found missing once. Rendering
 * to static markup is enough: every rule is an attribute, an element, or a
 * count, so no DOM is needed.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  GuardianSection,
  StudentSection,
} from "../../src/features/students/new-student/modal/person-sections.js";
import type { EnrollmentModel } from "../../src/features/students/new-student/new-student-dialog.js";
import { initialNewStudentState } from "../../src/features/students/new-student/reducer.js";

// The components compile to classic JSX under the test runner.
(globalThis as typeof globalThis & { React: typeof React }).React = React;

const INPUT_TAG = /<input\b[^>]*>/g;

type Overrides = { minor?: boolean; fields?: typeof initialNewStudentState.fields };

/** Only what the sections of the first step read from the registration. */
function render({ minor = false, fields = initialNewStudentState.fields }: Overrides = {}): string {
  const model = {
    state: { ...initialNewStudentState, fields },
    minor,
    today: "2026-12-15",
    lead: undefined,
    existingStudentId: "09444c84-c30d-4c2f-9827-29428c489e81",
    candidate: { isError: false },
  } as object as EnrollmentModel;
  return renderToStaticMarkup(
    createElement(
      "div",
      null,
      createElement(StudentSection, { model }),
      createElement(GuardianSection, { model }),
    ),
  );
}

function attribute(tag: string, name: string): string | null {
  // Static markup keeps React's camelCase for attributes such as `autoComplete`.
  const match = new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag);

  return match === null ? null : (match[1] ?? "");
}

void describe("new-student form contract", () => {
  const markup = render();
  const inputs = markup.match(INPUT_TAG) ?? [];

  void it("renders every wizard text control", () => {
    const names = inputs.map((tag) => attribute(tag, "name"));

    assert.deepEqual(names, [
      "fullName",
      "birthDate",
      "cpf",
      "rg",
      "phone",
      "email",
      "guardianName",
      "guardianBirthDate",
      "guardianCpf",
      "guardianRg",
      "guardianPhone",
      "guardianEmail",
    ]);
  });

  void it("gives every control a placeholder and keeps browser autofill out", () => {
    for (const tag of inputs) {
      assert.notEqual(attribute(tag, "placeholder"), null, tag);
      assert.notEqual(attribute(tag, "placeholder"), "", tag);
      assert.equal(attribute(tag, "autocomplete"), "off", tag);
    }
  });

  void it("uses masked text for both birth dates without a document selector", () => {
    const birthDate = inputs.find((tag) => attribute(tag, "name") === "birthDate") ?? "";
    assert.equal(attribute(birthDate, "inputmode"), "numeric");
    assert.doesNotMatch(markup, /type="date"/u);
    assert.doesNotMatch(markup, /role="radiogroup"|CPF<\/button>|RG<\/button>/u);
  });

  void it("shows CPF and RG without making either individually mandatory", () => {
    assert.equal(markup.includes('role="combobox"'), false);
    assert.equal(markup.includes("<select"), false);
    assert.equal(markup.includes('data-slot="segmented-control"'), false);
    for (const name of ["cpf", "rg", "guardianCpf", "guardianRg"]) {
      const control = inputs.find((tag) => attribute(tag, "name") === name);
      assert.ok(control);
      assert.equal(attribute(control, "aria-required"), null);
    }
  });

  void it("keeps guardian fields visible with an optional badge for adults", () => {
    assert.match(markup, /name="guardianName"/u);
    assert.match(markup, /data-slot="badge"[^>]*>Opcional<\/span>/u);
    assert.doesNotMatch(markup, /Adicionar responsável|Remover responsável/u);
  });

  void it("marks the guardian as required for minors", () => {
    const minor = render({ minor: true });
    assert.match(minor, /data-slot="badge"[^>]*>Obrigatório<\/span>/u);
    assert.match(minor, /aria-required="true"[^>]*name="guardianName"/u);
  });
});

void it("masks both student and guardian documents when reopening a registration", () => {
  const markup = render({
    fields: {
      ...initialNewStudentState.fields,
      rg: "492321413",
      guardianRg: "01234567x",
      cpf: "12345678901",
    },
  });
  for (const value of ["49.232.141-3", "01.234.567-X", "123.456.789-01"])
    assert.ok(markup.includes(`value="${value}"`));
});
