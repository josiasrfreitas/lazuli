import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";

import type { JsonValue } from "../../src/catalog/definition.js";
import { catalogClient } from "../../src/catalog/client.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import { instructionRules } from "../../src/catalog/model/instructions.js";
import { listingForModel, queryTool, runQueryTool } from "../../src/catalog/model/query.js";
import {
  BLOCK_LIMITS,
  parseAnswer,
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
    const base = client.list().items;
    assert.ok(base.every((item) => "inputSchema" in item));
    for (const entry of client.list("model").items)
      assert.equal("inputSchema" in entry, false, entry.key);
    const tool = queryTool(client);
    if (profile === "TEACHER") {
      assert.equal(tool, undefined);
    } else {
      assert.ok(tool);
      assert.equal(tool.name, "consultar");
      assert.deepEqual(tool.inputSchema.properties.key.enum, keys);
    }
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

void it("sends a three-student class through the model tool", async () => {
  const item = { ...pendingItem, provenance: personLevelItem.provenance };
  const client = catalogClient(sessionFor("ADMIN", { client: "chat", items: [item] }));
  const { forModel, forInterface } = await runQueryTool(client, { key: item.key, input: {} });
  assert.equal(forInterface.status, "ok");
  assert.deepEqual(forInterface.rows, [{ turma: "E1", alunos: 3 }]);
  assert.deepEqual(forModel, forInterface.model);
  assert.deepEqual(forInterface.model.rows, [{ turma: "Turma A", alunos: 3 }]);
});

void it("pins the instruction text", () => {
  assert.equal(
    instructionRules,
    `Responda em português do Brasil. Não descreva telas do sistema.
Responda em texto sem chamar a ferramenta se:
- Privacidade: recuse relatos individuais, dados pessoais e envio de listas nominais ao modelo.
- Dados ausentes: informe a limitação. Não substitua o pedido por outros dados ou agregados.
- Ambiguidade: peça esclarecimento.
Ao consultar, cite nos blocos o id da chamada e os nomes das colunas. A interface calcula os valores.
Nunca invente números. No texto, cite apenas números recebidos.
Sem as linhas, use o formato e os resumos. Nunca afirme tendências entre linhas que não recebeu.
Um valor agendado indica um vencimento e não é uma previsão de recebimento.
Se o resultado não permitir o gráfico ou a tabela solicitada, explique essa limitação.`,
  );
});

function accepts(blocks: JsonValue, results: Map<string, KnownResult>): boolean {
  return parseAnswer({ blocks }, results).ok;
}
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
  assert.ok(accepts([chart, stat, table, { type: "text", text: "Total mensal" }], calls));
  assert.deepEqual(filterRows(result.rows, [{ column: "total", op: ">", value: 10 }]), []);
});
void it("limits tables and comparisons to the authorized result columns", () => {
  const comparison = { result: "r1", column: "total", aggregate: "sum", label: "Outro" };
  assert.ok(accepts([{ ...stat, comparison }], calls));
  assert.ok(!accepts([{ ...table, columns: ["professor", "total"] }], calls));
  assert.ok(!accepts([{ ...stat, comparison: { ...comparison, result: "r2" } }], calls));
  const where = [{ column: "professor", op: "=", value: "Docente" }];
  assert.ok(!accepts([{ ...stat, comparison: { ...comparison, where } }], calls));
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
    assert.ok(!accepts([block], calls));
  }
  const rows = Array.from({ length: BLOCK_LIMITS.tableRows + 1 }, () => ({ total: 1 }));
  assert.ok(!accepts([table], new Map([["r1", { ...result, rows }]])));
});

function categories(count: number): Map<string, KnownResult> {
  const rows = Array.from({ length: count }, (_unused, index) => ({
    mes: String(index),
    total: 1,
  }));
  return new Map([["r1", { ...result, rows }]]);
}

for (const mark of ["line", "area"]) {
  void it(`caps bars with ${mark} at 24 categories and ${mark} alone at 120`, () => {
    const series = [{ mark, column: "total" }];
    const mixed = { ...chart, series: [...series, ...chart.series] };
    const continuous = { ...chart, series };
    assert.ok(accepts([mixed], categories(24)));
    assert.ok(!accepts([mixed], categories(25)));
    assert.ok(accepts([continuous], categories(120)));
    assert.ok(!accepts([continuous], categories(121)));
  });
}

void it("rejects seven blocks", () => {
  assert.ok(
    !accepts(
      Array.from({ length: 7 }, () => table),
      calls,
    ),
  );
});
void it("rejects four filters", () => {
  const where = Array.from({ length: 4 }, () => ({ column: "total", op: ">", value: 0 }));
  assert.ok(!accepts([{ ...table, where }], calls));
});
void it("rejects long chart and table titles", () => {
  for (const block of [chart, table])
    assert.ok(!accepts([{ ...block, title: "a".repeat(81) }], calls));
});
void it("rejects a long series label", () => {
  const series = [{ mark: "line", column: "total", label: "a".repeat(41) }];
  assert.ok(!accepts([{ ...chart, series }], calls));
});
void it("rejects long stat and comparison labels", () => {
  const label = "a".repeat(61);
  assert.ok(!accepts([{ ...stat, label }], calls));
  const comparison = { result: "r1", column: "total", aggregate: "sum", label };
  assert.ok(!accepts([{ ...stat, comparison }], calls));
});
void it("rejects nine table columns", () => {
  const columns = Array.from({ length: 9 }, () => "total");
  assert.ok(!accepts([{ ...table, columns }], calls));
});
void it("rejects 601 characters of text", () => {
  assert.ok(!accepts([{ type: "text", text: "a".repeat(601) }], calls));
});
void it("rejects nine split values", () => {
  assert.ok(!accepts([{ ...chart, splitBy: "mes" }], categories(9)));
});
void it("rejects a missing sort column", () => {
  assert.ok(!accepts([{ ...table, sortBy: { column: "missing", direction: "asc" } }], calls));
});
void it("removes restricted output columns for SECRETARY", () => {
  const client = catalogClient(sessionFor("SECRETARY", { client: "chat" }));
  const entry = client.list("model").items.find((item) => item.key === personLevelItem.key);
  assert.ok(entry);
  assert.equal("inputSchema" in entry, false);
  assert.deepEqual(
    entry.columns.map((column) => column.name),
    ["frequencia_pct"],
  );
});
void it("omits consultar for TEACHER", () => {
  assert.equal(queryTool(catalogClient(sessionFor("TEACHER", { client: "chat" }))), undefined);
});
void it("exposes only combined validation and rejects 601 characters in the public API", async () => {
  const api = await import("@lazuli/api");
  for (const key of ["specSchema", "blockSchema", "validateBlocks"])
    assert.equal(key in api, false);
  const answer = api.createAnswer(catalogClient(sessionFor("ADMIN", { client: "chat" })));
  assert.deepEqual(
    api.validateAnswer({ blocks: [{ type: "text", text: "a".repeat(601) }] }, answer),
    { ok: false, error: { code: "invalid_block", block: 1 } },
  );
  assert.deepEqual(api.validateAnswer({ blocks: [table], extra: true }, answer), {
    ok: false,
    error: { code: "invalid_spec", block: null },
  });
});
void it("isolates calls by answer, identity and client, including failures and duplicate ids", async () => {
  const { createAnswer, validateAnswer } = await import("@lazuli/api");
  const admin = catalogClient(sessionFor("ADMIN", { client: "chat" }));
  const own = createAnswer(admin);
  const input = { key: personLevelItem.key, input: {} };
  const spec = { blocks: [{ ...table, columns: ["valor"] }] };
  const failure = { ok: false, error: { code: "invalid_block", block: 1 } };
  const success = await own.run("r1", input);
  assert.equal(success.forInterface.status, "ok");
  assert.deepEqual(validateAnswer(spec, own), { ok: true, spec });
  await assert.rejects(own.run("r1", input), { message: "Identificador de chamada inválido." });
  for (const client of [
    admin,
    catalogClient(sessionFor("SECRETARY", { client: "chat" })),
    catalogClient(sessionFor("ADMIN", { client: "app" })),
  ]) {
    const next = createAnswer(client);
    assert.deepEqual(validateAnswer(spec, next), failure);
    const foreign = await next.run("r1", success.forInterface);
    assert.equal(foreign.forInterface.status, "invalid");
    assert.deepEqual(validateAnswer(spec, next), failure);
  }
});

void it("returns only the block position for a private category limit", () => {
  const blocks = [{ type: "text", text: "Resumo" }, chart];
  assert.deepEqual(parseAnswer({ blocks }, categories(25)), {
    ok: false,
    error: { code: "invalid_block", block: 2 },
  });
});

void it("applies the thousand-row table cap to matching rows", () => {
  const results = categories(BLOCK_LIMITS.tableRows + 1);
  assert.ok(accepts([{ ...table, where: [{ column: "mes", op: "!=", value: "0" }] }], results));
  assert.ok(
    !accepts([{ ...table, where: [{ column: "mes", op: "!=", value: "absent" }] }], results),
  );
});
