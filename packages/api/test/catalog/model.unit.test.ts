import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";

import { catalogClient } from "../../src/catalog/client.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import { instructionRules } from "../../src/catalog/model/instructions.js";
import { listingForModel, queryTool, runQueryTool } from "../../src/catalog/model/query.js";
import {
  BLOCK_LIMITS,
  validateBlocks,
  filterRows,
  type KnownResult,
} from "../../src/catalog/model/blocks.js";
import {
  sessionFor,
  staffRecordsItem,
  pendingItem,
  personLevelItem,
} from "../support/catalog-fixtures.js";

const pedagogical = [
  "indicadores_pedagogicos",
  "demanda_por_estagio",
  "frequencia_turma",
  "frequencia_semanal",
  "composicao_saude",
  "cobertura_indicadores",
  "retencao_semestral",
];
const all = [
  "indicadores_pedagogicos",
  "receita_mensal",
  ...pedagogical.slice(1),
  "receita_anual",
  "meios_pagamento",
  "saldo_vencido",
  "atraso_por_faixa",
  "parcelas_vencidas",
  "posicao_recebiveis",
];
const adminHash = "e0fe4adee408301db9374f65816ea7c4627be415ab238e7a772da0467b2595e0";
const invalid = { code: "invalid", message: "Consulta inválida. Confira a chave e os parâmetros." };

for (const [profile, keys, size, hash] of [
  ["SYSTEM_ADMIN", all, 4552, adminHash],
  ["ADMIN", all, 4552, adminHash],
  [
    "COORDINATOR",
    [...pedagogical, "parcelas_vencidas"],
    2850,
    "f6fef9804e0355fec68e12bf650d83521c0c5b05b6a82a762b27e3752318c5e6",
  ],
  [
    "SECRETARY",
    pedagogical,
    2569,
    "af9160a592d14249ac41f4d8e4c9a4a8a5875b3a4061d4c5f3b89fd42a43bd8f",
  ],
  ["TEACHER", [], 0, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
] as const) {
  void it(`pins the chat listing, enum and value-free refusal for ${profile}`, async () => {
    const client = catalogClient(
      sessionFor(profile, { client: "chat", items: CATALOG_ITEMS, offersPendingItems: true }),
    );
    const listing = listingForModel(client);
    assert.equal(listing.length, size);
    assert.equal(createHash("sha256").update(listing).digest("hex"), hash);
    assert.equal(listingForModel(client), listing);
    const tool = queryTool(client);
    assert.equal(tool.name, "consultar");
    assert.deepEqual(tool.inputSchema.properties.key.enum, keys);
    assert.deepEqual(
      listing
        .split("\n")
        .slice(1)
        .map((line) => line.slice(2, line.indexOf(":"))),
      keys,
    );
    const fixtures = catalogClient(
      sessionFor(profile, { client: "chat", offersPendingItems: true }),
    );
    for (const key of [staffRecordsItem.key, pendingItem.key]) {
      const output = await runQueryTool(fixtures, { key, input: {} });
      assert.deepEqual(output.forModel, invalid);
    }
  });
}

void it("cannot use app scope or select a client in the envelope", async () => {
  const app = catalogClient(sessionFor("SYSTEM_ADMIN", { client: "app" }));
  const key = staffRecordsItem.key;
  const direct = await app.run(key);
  assert.equal(direct.status, "ok");
  assert.equal(listingForModel(app), "");
  const output = await runQueryTool(app, { key, input: {} });
  assert.deepEqual(output.forModel, invalid);
  const chat = catalogClient(sessionFor("SYSTEM_ADMIN", { client: "chat" }));
  for (const input of [
    null,
    {},
    { key: personLevelItem.key, input: [] },
    { key: personLevelItem.key, input: {}, client: "app" },
    { key: personLevelItem.key, input: { filters: { situacao: "segredo" } } },
  ]) {
    const output = await runQueryTool(chat, input);
    assert.deepEqual(output.forModel, invalid);
  }
});

void it("redacts denials for gated filters", async () => {
  const chat = catalogClient(sessionFor("SECRETARY", { client: "chat" }));
  const result = await runQueryTool(chat, {
    key: personLevelItem.key,
    input: { filters: { situacao: "em_dia" } },
  });
  assert.deepEqual(result.forModel, { code: "denied", message: "Consulta não autorizada." });
});

void it("keeps small groups on the interface and delegates school rows to the catalog", async () => {
  const item = {
    ...pendingItem,
    provenance: personLevelItem.provenance,
    groupSizeMeasure: "alunos",
  };
  for (const population of [undefined, "school"] as const) {
    const client = catalogClient(
      sessionFor("ADMIN", { client: "chat", items: [population ? { ...item, population } : item] }),
    );
    const { forModel, forInterface } = await runQueryTool(client, { key: item.key, input: {} });
    assert.equal(forInterface.status, "ok");
    assert.deepEqual(forInterface.rows, [{ turma: "E1", alunos: 3 }]);
    assert.deepEqual(forModel, forInterface.model);
    assert.equal("rows" in forModel, Boolean(population));
  }
});

void it("pins the instruction text", () => {
  assert.equal(
    instructionRules,
    `Responda em português do Brasil. Não descreva telas do sistema.
Se nenhum item do catálogo cobrir a pergunta, diga isso.
Use consultar e cite nos blocos o id da chamada e os nomes das colunas. A interface calcula os valores.
Nunca invente números. No texto, cite apenas números recebidos.
Sem as linhas, use o formato e os resumos. Nunca afirme tendências entre linhas que não recebeu.
Um valor agendado indica um vencimento e não é uma previsão de recebimento.
Se o resultado não permitir o gráfico ou a tabela solicitada, explique essa limitação.`,
  );
});

const result: KnownResult = {
  columns: [
    { name: "mes", type: "date", label: "Mês", identifiesPerson: false },
    { name: "total", type: "money", label: "Total", identifiesPerson: false },
  ],
  rows: [{ mes: "2026-01", total: 10 }],
};
const calls = new Map([["r1", result]]);
// oxlint-disable-next-line eslint-compat/id-length -- Public chart category key.
const chart = { type: "chart", result: "r1", x: "mes", series: [{ mark: "bar", column: "total" }] };
const stat = { type: "stat", result: "r1", column: "total", label: "Valor", aggregate: "sum" };
const table = { type: "table", result: "r1", columns: ["mes", "total"] };
void it("accepts references for all renderers and filters interface rows", () => {
  assert.deepEqual(
    validateBlocks([chart, stat, table, { type: "text", text: "Total mensal" }], calls),
    [],
  );
  assert.deepEqual(filterRows(result.rows, [{ column: "total", op: ">", value: 10 }]), []);
});
void it("rejects missing calls, columns, inline values and excessive series or rows", () => {
  for (const block of [
    { ...table, result: "r2" },
    { ...table, columns: ["inexistente"] },
    // oxlint-disable-next-line eslint-compat/id-length -- Public chart category key.
    { ...chart, x: "inexistente" },
    { ...stat, value: 123 },
    {
      ...stat,
      comparison: {
        result: "r1",
        column: "total",
        aggregate: "sum",
        label: "Outro",
        where: [{ column: "erro", op: "=", value: 1 }],
      },
    },
    { ...chart, series: Array.from({ length: BLOCK_LIMITS.series + 1 }, () => chart.series[0]!) },
    { ...table, limit: BLOCK_LIMITS.tableRows + 1 },
  ]) {
    assert.ok(validateBlocks([block], calls).length);
  }
  const rows = Array.from({ length: BLOCK_LIMITS.tableRows + 1 }, () => ({ total: 1 }));
  assert.ok(validateBlocks([table], new Map([["r1", { ...result, rows }]])).length);
});
