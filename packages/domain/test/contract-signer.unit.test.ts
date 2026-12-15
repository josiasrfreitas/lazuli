import assert from "node:assert/strict";
import { it } from "node:test";
import { contractPayerRole, suggestedContractSigner } from "@lazuli/domain";

const student = { name: "Ana Souza", document: "123.456.789-01" };
const guardian = { name: "Márcia Souza", document: null };

void it("recognizes the payer by document and falls back to the name", () => {
  const people = { student, guardian };
  assert.equal(contractPayerRole({ name: "A. Souza", document: "12345678901" }, people), "student");
  assert.equal(contractPayerRole({ name: " marcia  souza " }, people), "guardian");
  assert.equal(contractPayerRole({ name: "Tio Paulo" }, people), "other");
  assert.equal(contractPayerRole({ name: "Ana Souza" }, { student, guardian: null }), "student");
});

void it("does not take a namesake with another document for the student", () => {
  const payer = { name: "Ana Souza", document: "99999999999" };
  assert.equal(contractPayerRole(payer, { student, guardian }), "other");
});

void it("suggests the guardian for a minor and the payer for an adult", () => {
  const suggest = suggestedContractSigner;
  assert.equal(suggest({ minor: true, hasGuardian: true, payer: "student" }), "guardian");
  assert.equal(suggest({ minor: true, hasGuardian: false, payer: "student" }), "other");
  assert.equal(suggest({ minor: false, hasGuardian: true, payer: "student" }), "student");
  assert.equal(suggest({ minor: false, hasGuardian: true, payer: "guardian" }), "guardian");
  assert.equal(suggest({ minor: false, hasGuardian: true, payer: "other" }), "other");
});
