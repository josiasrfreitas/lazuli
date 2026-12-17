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
