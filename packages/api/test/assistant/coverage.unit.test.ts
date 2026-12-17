import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { coverage } from "../../src/assistant/coverage.js";
import { sources } from "../../src/assistant/sources/index.js";

void it("requires an assistant coverage decision for each Prisma model", () => {
  const schema = readFileSync(new URL("../../../db/prisma/schema.prisma", import.meta.url), "utf8");
  const models = new Set(
    [...schema.matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map(([, name]) => name ?? ""),
  );
  const errors: string[] = [];
  for (const model of models) {
    if (!Object.hasOwn(coverage, model)) errors.push(`${model} sem decisão de cobertura do Lápis.`);
  }
  for (const [model, decision] of Object.entries(coverage)) {
    if (!models.has(model)) errors.push(`Modelo inexistente no Prisma: ${model}.`);
    if ("excluded" in decision && !decision.excluded.trim())
      errors.push(`${model} excluído sem motivo.`);
  }
  assert.equal(errors.length, 0, errors.join("\n"));
});

void it("matches covered and pending topics against the registered sources", () => {
  const topics = new Set(sources.map((source) => source.key));
  const errors: string[] = [];
  for (const [model, decision] of Object.entries(coverage)) {
    if ("excluded" in decision) continue;
    for (const topic of decision.covered ?? []) {
      if (!topics.has(topic)) errors.push(`${model} cita assunto inexistente: ${topic}.`);
    }
    for (const topic of decision.pending ?? []) {
      if (topics.has(topic))
        errors.push(`${model}: ${topic} já existe. Mova de pending para covered.`);
    }
  }
  assert.equal(errors.length, 0, errors.join("\n"));
});
