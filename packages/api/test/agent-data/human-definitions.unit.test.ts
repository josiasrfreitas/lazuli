import assert from "node:assert/strict";
import { it } from "node:test";
import {
  factIndex,
  formulaDescriptions,
  measures,
  projectFacts,
  validateFacts,
} from "../../src/agent-data/index.js";
import { receivables } from "../../src/catalog/datasets/receivables.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import { staff } from "../support/catalog-probes.js";

const jargon =
  /_|[\p{L}\d]\.[\p{L}\d]|\b(?:excluir|olha|sql|select|from|join|where|filter|group|order|by|sum|avg|count|distinct|coalesce|nullif|null|case|when|then|else|end|having|over|partition|share|lead|leads|churn|health|score|ticket|student|payment|payer|enrollment|status|dashboard|ledger|correction|other|active|overdue|waived|id|uuid)\b/u;
void it("keeps every human definition short and free of identifiers, SQL and English jargon", () => {
  const fields = [
    ...measures,
    ...Object.values(receivables.measures),
    ...CATALOG_ITEMS.flatMap((item) => [
      ...Object.values(item.measures),
      ...Object.values(item.derived ?? {}),
    ]),
  ];
  for (const text of [
    ...fields.map((field) => field.humanDescription),
    ...Object.values(formulaDescriptions),
  ]) {
    assert.match(text, /^[^.]+(?:\. [^.]+){0,2}\.$/u);
    assert.doesNotMatch(text, /[a-z][A-Z]/u);
    assert.doesNotMatch(text.toLowerCase(), jargon);
  }
});

void it("projects plain definitions for the selected measure and its share without exposing model instructions", () => {
  const prompt = factIndex(staff("ADMIN"));
  assert.match(
    prompt,
    /Previsto em reais por vencimento, inclusive nas férias, com ajustes e sem dispensas/u,
  );
  assert.doesNotMatch(prompt, /previsto para entrar/u);
  const request = validateFacts(
    { client: "chat", staffUser: staff("ADMIN") },
    {
      dataset: "recebiveis",
      groupBy: ["mes"],
      measures: ["parcela.previsto"],
      expressions: [{ as: "participacao", expr: { fn: "share", args: ["parcela.previsto"] } }],
    },
  );
  assert.ok(request);
  const result = projectFacts(request, []);
  assert.equal(result.status, "ok");
  assert.match(result.analysis!.measures[0]!.description, /data de vencimento/u);
  assert.match(result.analysis!.formulas[0]!.description, /percentual sobre o total/u);
  assert.doesNotMatch(JSON.stringify(result), /Excluir pedido|parcelas_vencidas/u);
  assert.doesNotMatch(JSON.stringify(result.model), /previsto para entrar/u);
});
