import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { stageLabel } from "../../src/assistant/sources/labels.js";
import { personKinds } from "../../src/assistant/sources/contract.js";
import { grants, page } from "../../src/assistant/window.js";

function example(): Aliases {
  return new Aliases(
    createAliasBook(),
    new Map([["first", { name: "Clara Teste", kind: "ALUNO", cpf: "12345678901" }]]),
  );
}
void it("does not reveal intermediate references even when typed literally", () => {
  const aliases = example();
  for (const token of [aliases.token("first"), String(aliases.document("first"))]) {
    aliases.mask(token);
    assert.deepEqual(aliases.deliver(token), { text: "", unknown: [token] });
  }
});
void it("protects lowercase names outside clear idioms", () => {
  const aliases = example();
  assert.match(aliases.mask("quanto clara deve?"), /ALUNO_/u);
  assert.equal(aliases.mask("de forma clara"), "de forma clara");
});
void it("rejects alias-shaped stage codes", () => {
  const aliases = example();
  assert.equal(
    stageLabel(aliases, { id: "stage", internalCode: "aluno_001" }),
    "Estágio sem código 001",
  );
});
function show(
  ...[name, value, source = "lista_parcelas"]: [string, string | null, string?]
): ReturnType<typeof page>["rows"][number] | undefined {
  const aliases = example();
  aliases.mask("Clara");
  const columns = [name, "saldo_reais"];
  return page(
    { conversation: "id", result: "r1", columns, limit: 1, offset: 0 },
    {
      aliases,
      result: {
        name: source,
        columns: columns.map((key) => ({ name: key, type: "text" })),
        rows: [{ [name]: value, saldo_reais: 10 }],
        total: 1,
        filters: {},
        cut: false,
      },
    },
  ).rows[0];
}
void it("never expands labels or categories as names", () => {
  assert.deepEqual(show("situacao", "ALUNO_001"), {
    situacao: "Referência indisponível",
    saldo_reais: 10,
  });
});
void it("keeps the balance beside an opaque technical reference", () => {
  for (const key of ["parcela", "pedido", "contrato"])
    assert.deepEqual(show(key, "REF_001"), { [key]: "Registro 1", saldo_reais: 10 });
});

void it("resolves granted calculated aliases under new and joined names", () => {
  for (const key of ["devedor", "r2_aluno"])
    assert.deepEqual(show(key, "ALUNO_001", "calcular"), { [key]: "Clara Teste", saldo_reais: 10 });
  assert.deepEqual(show("item", "REF_050", "calcular"), { item: "Registro 1", saldo_reais: 10 });
});
void it("distinguishes an unavailable alias from a missing value", () => {
  assert.deepEqual(show("devedor", "ALUNO_002", "calcular"), {
    devedor: "Referência indisponível",
    saldo_reais: 10,
  });
  assert.deepEqual(show("aluno", "TURMA_001"), {
    aluno: "Referência indisponível",
    saldo_reais: 10,
  });
  assert.deepEqual(show("devedor", null, "calcular"), { devedor: null, saldo_reais: 10 });
});

for (const kind of personKinds) {
  void it("expands only granted " + kind + " references", () => {
    const aliases = new Aliases(
      createAliasBook(),
      new Map([
        ["first", { name: "Primeira Pessoa", kind }],
        ["other", { name: "Outra Pessoa", kind }],
      ]),
    );
    const first = aliases.token("first"),
      other = aliases.token("other");
    const result = {
      name: "lista_alunos",
      columns: [{ name: "aluno", type: "text" as const }],
      rows: [{ aluno: first }],
      total: 1,
      filters: {},
      cut: false,
    };
    aliases.book.reads.set("r1", grants(result));
    const window = page(
      { conversation: "id", result: "r2", columns: ["aluno"], limit: 2, offset: 0 },
      {
        aliases,
        result: {
          ...result,
          name: "calcular",
          total: 2,
          rows: [{ aluno: first }, { aluno: other }],
        },
      },
    );
    assert.deepEqual(window.rows, [
      { aluno: "Primeira Pessoa" },
      { aluno: "Referência indisponível" },
    ]);
  });
}

void it("protects ordered fragments, optional particles and ambiguous surnames", () => {
  const entries = new Map([
    ["a", { name: "Maria Beatriz de Fagundes Souza", kind: "ALUNO" as const }],
    ["b", { name: "Carlos Fagundes", kind: "ALUNO" as const }],
  ]);
  const masks = new Aliases(createAliasBook(), entries);
  for (const literal of [
    "Beatriz Fagundes",
    "Beatriz de Fagundes",
    "beatriz souza",
    "Maria Fagundes Souza",
  ]) {
    assert.match(masks.mask("Quanto " + literal + " deve?"), /^Quanto ALUNO_\d+ deve\?$/u);
  }
  assert.match(masks.mask("Quanto Fagundes deve?"), /PESSOA_AMBIGUA_/u);
  assert.doesNotMatch(masks.mask("Quanto Fagundes deve?"), /Fagundes/iu);
});
void it("protects capitalized surnames while keeping ordinary lowercase words", () => {
  const masks = new Aliases(
    createAliasBook(),
    new Map([["a", { name: "Luisa Campos", kind: "ALUNO" }]]),
  );
  assert.match(masks.mask("Quanto Campos deve?"), /ALUNO_/u);
  assert.match(masks.mask("aluna campos"), /ALUNO_/u);
  assert.match(masks.mask("Campos da tabela"), /^ALUNO_\d+ da tabela$/u);
  assert.equal(masks.mask("quais campos"), "quais campos");
  assert.equal(masks.mask("mostre os campos"), "mostre os campos");
});
void it("distinguishes custom codes, embedded aliases and registered names", () => {
  const aliases = example();
  const code = (internalCode: string): string | null =>
    stageLabel(aliases, { id: "stage", internalCode });
  assert.equal(code("New_1.2-B"), "New_1.2-B");
  assert.equal(aliases.deliver("New_1.2-B").text, "New_1.2-B");
  assert.equal(code("MariaSilva"), "MariaSilva");
  for (const value of [
    "ALUNO_001",
    "XALUNO_001Z",
    "ClaraTeste",
    "X-Clara-2",
    "REF_1",
    "TURMA_13",
    "DOCUMENTO_1",
  ])
    assert.match(String(code(value)), /^Estágio sem código /u);
});

void it("keeps initials, short surnames and embedded syllables out of standalone matches", () => {
  const directory = new Map(
    ["Maria B. Silva", "Ana A Costa", "Bruno Li", "Lucas Ter"].map((name, index) => [
      String(index),
      { name, kind: "ALUNO" as const },
    ]),
  );
  const aliases = new Aliases(createAliasBook(), directory);
  for (const text of [
    "Quanto a escola recebeu?",
    "Quanto a turma deve para a escola?",
    "efeito de ter menos aluno",
  ])
    assert.equal(aliases.mask(text), text);
  for (const code of ["B1", "A2", "Elite1", "Intermed"])
    assert.equal(aliases.containsName(code), false);
  for (const name of ["Ana A Costa", "Bruno Li", "B. Silva"])
    assert.match(aliases.mask(name), /^ALUNO_\d+$/u);
});
void it("preserves function words across all middle initials", () => {
  const directory = new Map(
    Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => [
      letter,
      { name: "Maria " + letter + ". Silva", kind: "ALUNO" as const },
    ]),
  );
  const aliases = new Aliases(createAliasBook(), directory);
  for (const word of "a o e da do de em no na um para com por".split(" ")) {
    const text = "Quanto " + word + " escola recebeu?";
    assert.equal(aliases.mask(text), text);
  }
});

void it("protects surnames alone or at the start of any sentence", () => {
  const aliases = new Aliases(
    createAliasBook(),
    new Map([["a", { name: "Maria Beatriz Fagundes", kind: "ALUNO" }]]),
  );
  for (const question of [
    "Fagundes pagou?",
    "Outra. Fagundes pagou?",
    "Sim! Fagundes pagou?",
    "Quem? Fagundes pagou?",
    "fagundes",
    "fagundes?",
    "FAGUNDES",
    "FaGunDeS!",
  ]) {
    assert.match(aliases.mask(question), /ALUNO_\d+/u);
  }
});

void it("shows the names a calculation gathered in one cell, only when each one is granted", () => {
  const aliases = new Aliases(
    createAliasBook(),
    new Map([
      ["first", { name: "Primeira Pessoa", kind: "ALUNO" as const }],
      ["second", { name: "Segunda Pessoa", kind: "ALUNO" as const }],
      ["other", { name: "Outra Pessoa", kind: "ALUNO" as const }],
    ]),
  );
  const [first, second] = [aliases.mask("Primeira Pessoa"), aliases.mask("Segunda Pessoa")];
  const other = aliases.token("other");
  const cell = (value: string): string | number | boolean | null | undefined =>
    page(
      { conversation: "c", result: "r1", columns: ["nomes"], offset: 0, limit: 10 },
      {
        aliases,
        result: {
          name: "calcular",
          columns: [{ name: "nomes", type: "text" }],
          rows: [{ nomes: value }],
          total: 1,
          filters: {},
          cut: false,
        },
      },
    ).rows[0]?.nomes;
  assert.equal(cell(first + "\n" + second), "Primeira Pessoa, Segunda Pessoa");
  assert.equal(cell(first + ", " + other), "Referência indisponível");
  assert.equal(cell("ver " + first + ", " + second), "Referência indisponível");
});
