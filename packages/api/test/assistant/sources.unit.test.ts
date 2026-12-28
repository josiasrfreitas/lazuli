import { agreements } from "../../src/assistant/sources/agreement-summary.js";
import { instructions } from "../../src/assistant/prompt.js";
import type { Row } from "../../src/assistant/result.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { planFilters } from "../../src/assistant/sources/filters.js";
import { classes } from "../../src/assistant/sources/classes.js";
import { installments } from "../../src/assistant/sources/installments.js";
import { students } from "../../src/assistant/sources/students.js";
import { lessons } from "../../src/assistant/sources/lessons.js";
import { interventions } from "../../src/assistant/sources/interventions.js";
import { createRegistry, permitted } from "../../src/assistant/sources/registry.js";

const references = {
  stages: new Map([["E1", "Etapa Inicial"]]),
  token: () => {
    throw new Error("Unexpected database id");
  },
  document: () => null,
  personIds: () => [],
  personRef: (value: string) => (/^(?:ALUNO|PAGADOR)_/u.test(value) ? value : undefined),
  matchesName: (cell: string | number | boolean | null, value: string) => cell === value,
};

void it("combines weekday membership, stage label and typed filters without changing the input", () => {
  const filters = { dias_da_turma: "terça-feira", estagio: "etapa inicial", com_vaga: true };
  const first = { dias_da_turma: "terça, quinta", estagio: "E1", com_vaga: true };
  const plan = planFilters({ source: classes, refs: references }, filters);
  const result = plan.select([
    first,
    { ...first, com_vaga: false },
    { ...first, dias_da_turma: "quinta" },
  ]);
  assert.deepEqual(result.rows, [first]);
  assert.deepEqual(result.filters, { ...filters, estagio: "E1" });
  assert.equal(filters.estagio, "etapa inicial");
});

void it("checks dates, types and filter names even before an empty read", () => {
  const invalid: Record<string, string>[] = [
    { de: "2026-02-29" },
    { de: "2026-01-02", ate: "2026-01-01" },
    { com_vaga: "true" },
    { constructor: "x" },
  ];
  for (const filters of invalid) {
    assert.throws(
      () => planFilters({ source: classes, refs: references }, filters),
      /Use de|Intervalo invertido|Filtro não aplicado/u,
    );
  }
});

void it("matches a person reference only in a declared person column", () => {
  const plan = planFilters({ source: students, refs: references }, { nomeContem: "ALUNO_001" });
  const result = plan.select([{ aluno: "ALUNO_001" }, { aluno: "ALUNO_002" }]);
  assert.deepEqual(result.rows, [{ aluno: "ALUNO_001" }]);
  assert.deepEqual(result.filters, { aluno: "ALUNO_001" });
  assert.throws(
    () =>
      planFilters(
        { source: students, refs: references },
        { campoNome: "turma", nomeContem: "ALUNO_001" },
      ),
    /coluna de pessoa/u,
  );
});

void it("refuses duplicate keys and invalid date axes", () => {
  assert.throws(() => createRegistry([classes, classes]), /Invalid source definition/u);
  assert.throws(
    () => createRegistry([{ ...classes, date: { ...classes.date, column: "turma" } }]),
    /Invalid source definition/u,
  );
});

void it("rejects invalid references in filters even without any matching row", () => {
  for (const filters of [
    { aluno: "ALUNO_Synthetic Example" },
    { nomeContem: "ALUNO_Synthetic Example" },
    { turma: "REF_Synthetic Example" },
  ]) {
    assert.throws(
      () => planFilters({ source: students, refs: references }, filters).select([]),
      /Referência inválida/u,
    );
  }
});

void it("requires a complete stage label before falling back to a partial code", () => {
  const rows = ["E1 · Trilha 1", "E1 · Trilha 2", "E1-A"].map((estagio) => ({ estagio }));
  const context = { source: students, refs: references };
  const select = (estagio: string): Row[] => planFilters(context, { estagio }).select(rows).rows;
  assert.throws(() => select("e1"), /E1 · Trilha 1, E1 · Trilha 2$/u);
  assert.deepEqual(select("E1 · Trilha 2"), [rows[1]]);
  assert.deepEqual(select("E1-A"), [rows[2]]);
  assert.deepEqual(
    planFilters(context, { estagio: "E1" }).select([{ estagio: "E1" }, rows[2] ?? {}]).rows,
    [{ estagio: "E1" }],
  );
});

void it("rejects multiple partial stage matches and accepts a unique one", () => {
  const rows = [{ estagio: "Z1-A" }, { estagio: "Z1-B" }];
  const context = { source: students, refs: references };
  assert.throws(() => planFilters(context, { estagio: "Z1" }).select(rows), /Z1-A, Z1-B$/u);
  assert.deepEqual(planFilters(context, { estagio: "B" }).select(rows).rows, [rows[1]]);
});

void it("does not substitute a partial stage when a filter removed the exact code", () => {
  const context = { source: students, refs: references, stageCodes: new Set(["e1", "e1-a"]) };
  const plan = planFilters(context, { estagio: "E1" });
  assert.throws(() => plan.select([{ estagio: "E1-A" }]), /Confira estagio/u);
});

for (const [source, field, valid, other] of [
  [classes, "situacao", "ARCHIVED", "ACTIVE"],
  [classes, "tipo", "VIP", "REGULAR"],
  [classes, "formato", "ONLINE", "IN_PERSON"],
  [classes, "dias_da_turma", "segunda", "terça"],
  [students, "situacao", "SUSPENDED", "ACTIVE"],
  [students, "dias_da_turma", "segunda", "terça"],
  [installments, "situacao", "WAIVED", "PAID"],
  [installments, "tipo", "OTHER", "TUITION"],
  [installments, "grupo", "acordo", "normal"],
  [installments, "dia_semana", "sábado", "quinta"],
] as const) {
  void it("accepts absent values and rejects unknown ones in " + source.key + "." + field, () => {
    const context = { source, refs: references };
    const filters = { [field]: valid };
    const selection = planFilters(context, filters).select([{ [field]: other }]);
    assert.deepEqual(selection.rows, []);
    assert.deepEqual(selection.filters, filters);
    const row = { [field]: valid };
    assert.deepEqual(planFilters(context, filters).select([row]).rows, [row]);
    assert.throws(
      () => planFilters(context, { [field]: "invalid" }).select([]),
      (error: Error) => error.message.includes(valid) && error.message.includes(other),
    );
  });
}

void it("reports the omitted suggestion count only beyond thirty", () => {
  const context = { source: classes, refs: references };
  const rows = Array.from({ length: 32 }, (_unused, index) => ({
    semestre: "value-" + String(index + 1),
  }));
  const select = (): Row[] => planFilters(context, { semestre: "missing" }).select(rows).rows;
  assert.throws(select, /value-30.*2 .*fora/u);
  rows.splice(30);
  assert.throws(select, /value-30$/u);
});

const installment = { aluno: "ALUNO_001", pagador: "PAGADOR_001", em_aberto: false };
for (const [field, other] of [
  ["pagador", "aluno"],
  ["aluno", "pagador"],
] as const) {
  void it("redirects a misplaced person token to " + other + " before filtering", () => {
    const token = installment[other];
    assert.throws(
      () =>
        planFilters(
          { source: installments, refs: references },
          { [field]: token, em_aberto: true },
        ),
      {
        message: `${token} não corresponde ao papel de ${field}. Use o filtro ${other}.`,
      },
    );
  });
}

void it("does not redirect a person present in both roles when other filters exclude them", () => {
  const plan = planFilters(
    { source: installments, refs: references },
    {
      pagador: installment.pagador,
      em_aberto: true,
    },
  );
  const result = plan.select([installment, { ...installment, aluno: installment.pagador }]);
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.notes, []);
});

void it("requires clarification for ambiguous person filters even with no rows", () => {
  const marker = "PESSOA_AMBIGUA_007";
  const filters: Record<string, string>[] = [
    { pagador: marker },
    { campoNome: "aluno", nomeContem: marker },
    { nomeComeca: marker },
  ];
  for (const filter of filters)
    assert.throws(
      () => planFilters({ source: installments, refs: references }, filter).select([]),
      /mais de uma pessoa.*referências.*pergunte/u,
    );
});

void it("applies the visible payer reference for the same guardian and preserves the actual filter", () => {
  const book = createAliasBook();
  const refs = new Aliases(
    book,
    new Map([
      ["g", { name: "Example", kind: "RESPONSAVEL", cpf: "12345678909" }],
      ["p", { name: "Example", kind: "PAGADOR", cpf: "12345678909" }],
    ]),
  );
  const guardian = refs.token("g");
  const payer = refs.token("p");
  const context = { refs, source: installments };
  book.mentions.add(guardian);
  assert.throws(() => planFilters(context, { pagador: guardian }).select([]), /papel.*pagador/u);
  book.reads.set("r1", new Set([payer]));
  const filters: Record<string, string>[] = [
    { pagador: guardian },
    { nomeContem: guardian, campoNome: "pagador" },
  ];
  for (const filter of filters) {
    const plan = planFilters(context, filter);
    assert.equal(plan.people.get("pagador"), payer);
    const row = { pagador: payer };
    const selection = plan.select([row]);
    assert.deepEqual(selection.rows, [row]);
    assert.deepEqual(selection.filters, row);
  }
  book.mentions.clear();
  assert.throws(() => planFilters(context, { pagador: guardian }).select([]), /papel.*pagador/u);
});

void it("never treats an unrelated namesake as the equivalent payer", () => {
  const refs = new Aliases(
    createAliasBook(),
    new Map([
      ["g", { name: "Example", kind: "RESPONSAVEL" }],
      ["p", { name: "Example", kind: "PAGADOR" }],
    ]),
  );
  refs.mask("Example");
  const filter = { pagador: refs.token("g") };
  assert.throws(
    () => planFilters({ refs, source: installments }, filter).select([]),
    /papel.*pagador/u,
  );
});

void it("defines active enrollment separately from registration status in both instructions and student meaning", () => {
  const prompt = instructions({ role: "ADMIN", now: new Date(), semester: "2026.2" }, []);
  const definition = /aluno ativo.*matriculado_agora=true.*situacao.*cadastro/iu;
  assert.match(students.meaning, definition);
  assert.match(prompt, definition);
  assert.match(prompt, /contrato vencido ou pagamento pendente/u);
  assert.match(
    prompt,
    /matrícula paga, material pago e contrato assinado.*não registra a assinatura.*turma futura/u,
  );
});

void it("uses only disclosed equivalents for school roles and rejects unrelated namesakes", () => {
  const book = createAliasBook();
  const refs = new Aliases(
    book,
    new Map([
      ["teacher", { kind: "PROFESSOR", name: "Example", related: new Set(["guardian"]) }],
      ["guardian", { kind: "RESPONSAVEL", name: "Example" }],
      ["other", { kind: "COLABORADOR", name: "Example" }],
    ]),
  );
  const professor = refs.token("teacher");
  const guardian = refs.token("guardian");
  const other = refs.token("other");
  book.mentions.add(guardian);
  const context = { source: students, refs };
  assert.throws(() => planFilters(context, { professor: guardian }), /papel de professor/u);
  book.reads.set("r1", new Set([professor, other]));
  assert.equal(planFilters(context, { professor: guardian }).people.get("professor"), professor);
  assert.equal(
    planFilters(context, { responsavel: professor }).people.get("responsavel"),
    guardian,
  );
  assert.throws(() => planFilters(context, { responsavel: other }), /papel de responsavel/u);
  const filters = planFilters(
    { source: lessons, refs },
    { titular: professor, substituto: guardian },
  );
  assert.equal(filters.people.get("titular"), professor);
  assert.equal(filters.people.get("substituto"), professor);
  const staff = { source: interventions, refs };
  assert.equal(planFilters(staff, { colaborador: professor }).people.get("colaborador"), professor);
  assert.throws(() => planFilters(staff, { colaborador: guardian }), /papel de colaborador/u);
});
void it("prevents school performance filters and grouping for both operations profiles", () => {
  for (const role of ["SECRETARY", "COORDINATOR"] as const) {
    const actor = { id: "operations", role, client: "chat" as const };
    const source = permitted(interventions, actor);
    assert.ok(!source.columns.colaborador);
    assert.throws(
      () => planFilters({ source, refs: references }, { colaborador: "PROFESSOR_001" }),
      /Filtro não aplicado/u,
    );
    const schedule = permitted(lessons, actor);
    for (const name of ["professor", "titular", "substituto"])
      assert.ok(!Object.hasOwn(schedule.columns, name));
  }
});

void it("accepts a visible staff member or teacher as the negotiator", () => {
  const refs = new Aliases(
    createAliasBook(),
    new Map([
      ["teacher", { name: "Lara Inventada", kind: "PROFESSOR" }],
      ["staff", { name: "Lia Sintética", kind: "COLABORADOR" }],
    ]),
  );
  for (const name of ["Lara Inventada", "Lia Sintética"]) {
    const token = refs.mask("negociadora " + name).split(" ")[1]!;
    const plan = planFilters({ source: agreements, refs }, { negociador: token });
    assert.equal(plan.people.get("negociador"), token);
  }
});

void it("requires a complete stage title and never suggests raw titles", () => {
  const refs = { ...references, stages: new Map([["T5", "Intermediário 5"]]) };
  const select = (estagio: string): Row[] =>
    planFilters({ source: classes, refs }, { estagio }).select([{ estagio: "T5" }]).rows;
  assert.deepEqual(select("intermediario 5"), [{ estagio: "T5" }]);
  assert.throws(() => select("Intermediário"), /Não substitua por outro.*entre T5$/u);
});
