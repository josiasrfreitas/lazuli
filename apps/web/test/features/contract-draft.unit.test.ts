import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DraftPersonFields,
  SignerChoice,
} from "../../src/features/students/profile/contract-draft-fields.js";
import {
  missingKeys,
  saveRequest,
  otherParty,
  maskValue,
  requiredKey,
} from "../../src/features/students/profile/contract-draft-logic.js";
import type { StudentProfile } from "../../src/features/students/profile/logic.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;
function unexpectedEvent(): never {
  throw new Error("Unexpected interaction during render");
}
const today = "2026-12-11";
const profile = {
  id: "student",
  contact: { fullName: "Aluno", birthDate: null },
  notes: "informação interna",
  address: null,
  guardian: { id: "guardian", fullName: "Responsável", address: null },
} as StudentProfile;

void it("asks for one signer and keeps absent documents and address fields separate", () => {
  const choice = renderToStaticMarkup(
    React.createElement(SignerChoice, {
      signer: null,
      hasGuardian: true,
      onSelect: unexpectedEvent,
    }),
  );
  assert.match(choice, /Quem vai assinar o contrato\?/);
  for (const option of ["Aluno", "Responsável", "Outra pessoa"]) assert.ok(choice.includes(option));
  const absent = missingKeys(profile, "student");
  const markup = renderToStaticMarkup(
    React.createElement(DraftPersonFields, {
      who: "student",
      title: "Aluno",
      absent,
      values: {},
      saved: {},
      pending: {},
      today,
      submitted: false,
      onChange: unexpectedEvent,
      onCommit: unexpectedEvent,
    }),
  );
  assert.doesNotMatch(markup, /informação interna|type="date"/u);
  for (const name of [
    "cpf",
    "rg",
    "street",
    "number",
    "complement",
    "neighborhood",
    "postalCode",
    "city",
    "state",
  ])
    assert.ok(markup.includes('name="student-' + name + '"'));
  for (const tag of markup.match(/<input\b[^>]*>/gu) ?? []) {
    assert.match(tag, /autoComplete="off"/iu);
    assert.match(tag, /name="student-/u);
    assert.match(tag, /placeholder=/u);
  }
  assert.equal(requiredKey("cpf", { absent, values: { rg: "1234567" } }), false);
  assert.equal(requiredKey("rg", { absent, values: { cpf: "12345678901" } }), false);
  assert.equal(requiredKey("cpf", { absent, values: {} }), true);
});

void it("routes only valid data to the right record, never saving a third-party signer", () => {
  const cpf = maskValue("cpf", "12345678901");
  assert.equal(cpf, "123.456.789-01");
  assert.deepEqual(
    saveRequest(profile, { who: "student", values: { cpf, birthDate: "31/02/2001" }, today }),
    {
      studentId: "student",
      studentValues: { cpf: "12345678901" },
    },
  );
  assert.deepEqual(
    saveRequest(profile, {
      who: "guardian",
      values: { birthDate: "01/02/1980", city: "Maceió" },
      today,
    }),
    {
      studentId: "student",
      studentValues: {},
      guardianId: "guardian",
      guardianValues: { birthDate: "1980-02-01", address: { city: "Maceió" } },
    },
  );
  assert.equal(saveRequest(profile, { who: "other", values: { cpf }, today }), null);
  assert.equal(saveRequest(profile, { who: "student", values: { cpf: "123" }, today }), null);
  assert.deepEqual(
    otherParty({ city: "Maceió", state: "AL", street: "Rua A", number: "2", rg: "1234567" }),
    { address: "Rua A, 2", cityState: "Maceió/AL", rg: "1234567" },
  );
});

void it("locks only queued and confirmed fields and displays the submitted value", () => {
  const markup = renderToStaticMarkup(
    React.createElement(DraftPersonFields, {
      who: "student",
      title: "Aluno",
      absent: ["cpf", "rg", "city"],
      values: { cpf: "111", rg: "222" },
      pending: { cpf: "123.456.789-01" },
      saved: { rg: "456789" },
      today,
      submitted: false,
      onChange: unexpectedEvent,
      onCommit: unexpectedEvent,
    }),
  );
  const inputs = markup.match(/<input\b[^>]*>/gu) ?? [];
  assert.equal(inputs.length, 3);
  assert.match(inputs[0] ?? "", /readonly/iu);
  assert.ok(inputs[0]?.includes("123.456.789-01"));
  assert.match(inputs[1] ?? "", /readonly/iu);
  assert.ok(inputs[1]?.includes("456789"));
  assert.doesNotMatch(inputs[2] ?? "", /readonly/iu);
});
