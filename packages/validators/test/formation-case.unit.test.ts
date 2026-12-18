import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { formationCaseFormSchema, formationCaseSchema } from "../src/formation-case.js";

const base = { semesterId: randomUUID(), id: randomUUID(), eventId: randomUUID() };

void test("the class setup form still asks for what the short risk signal leaves out", () => {
  const risk = { ...base, kind: "RISK", narrative: "Pensa em sair" };
  assert.equal(formationCaseSchema.safeParse(risk).success, true);
  assert.equal(formationCaseFormSchema.safeParse(risk).success, false);
  assert.equal(formationCaseFormSchema.safeParse({ ...risk, verbalReport: false }).success, true);
});

void test("the class setup form still asks why a risk is resolved", () => {
  const review = { ...base, kind: "REVIEW", version: 1, reassessment: "RESOLVED" };
  assert.equal(formationCaseSchema.safeParse(review).success, true);
  assert.equal(formationCaseFormSchema.safeParse({ ...review, narrative: "" }).success, false);
  assert.equal(
    formationCaseFormSchema.safeParse({ ...review, narrative: "Conversou e fica" }).success,
    true,
  );
});
