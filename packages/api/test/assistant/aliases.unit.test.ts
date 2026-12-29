import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";

const aliases = new Aliases(
  createAliasBook(),
  new Map([
    [
      "first",
      { name: "Exemplo Sintético", kind: "ALUNO", documents: ["12345678909", "AB.345 67"] },
    ],
    ["second", { name: "Pessoa Fictícia", kind: "ALUNO", documents: ["321.654.987-00"] }],
  ]),
);
void it("matches document formatting in either direction without consuming adjacent business values", () => {
  assert.equal(aliases.mask("123.456.789-09 2026-01-02"), "ALUNO_001 2026-01-02");
  assert.equal(aliases.mask("123 456 789 09 em 15/12/2026"), "ALUNO_001 em 15/12/2026");
  assert.equal(aliases.mask("AB34567"), "ALUNO_001");
  assert.equal(aliases.mask("32165498700"), "ALUNO_002");
});
void it("redacts unknown contacts and preserves dates, currency and result references", () => {
  const values = "15/12/2026 R$ 12.345,67 r18";
  for (const item of [
    "987.654.321-10",
    "98765432110",
    "(11) 98765-4321",
    "fixture@example.invalid",
  ]) {
    assert.equal(aliases.mask(item + " " + values), "[contato não localizado] " + values);
  }
});
void it("keeps ordinary Portuguese words and limits ambiguous first names", () => {
  const entries = new Map(
    ["Clara", "Vitória", "Rosa", ...Array.from({ length: 15 }, () => "Ana")].map((name, index) => [
      String(index),
      { name: name + " Teste " + String(index), kind: "ALUNO" as const },
    ]),
  );
  const people = new Aliases(createAliasBook(), entries);
  const phrase = "Uma resposta clara é uma vitória no quadro rosa.";
  assert.equal(people.mask(phrase), phrase);
  const masked = people.mask("Ana");
  assert.match(masked, /PESSOA_AMBIGUA_/u);
  assert.equal(masked.match(/ALUNO_/gu)?.length, 8);
  assert.match(people.mask("professora Ana"), /sem correspondência como PROFESSOR/u);
  assert.match(people.mask("aluna Inexistente"), /PESSOA_NAO_LOCALIZADA_/u);
  assert.match(people.mask("alunos com sobrenome Teste"), /BUSCA_/u);
});
void it("marks proven roles together and distinguishes a teacher who has the same name", () => {
  const name = "Teste Único";
  const cpf = "12345678909";
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["a", { name, kind: "ALUNO", cpf, documents: [cpf] }],
      ["b", { name, kind: "PAGADOR", cpf, documents: [cpf] }],
      ["c", { name, kind: "PROFESSOR" }],
    ]),
  );
  assert.match(people.mask("１２３.456.789-09"), /Mesma pessoa nos papéis ALUNO_\d+, PAGADOR_\d+/u);
  assert.match(people.mask("professora " + name), /^professora PROFESSOR_\d+$/u);
  assert.match(people.mask(name), /PESSOA_AMBIGUA_/u);
});
void it("retains prefix and substring searches across turns without persisting the fragment", () => {
  const book = createAliasBook();
  const entries = new Map([["first", { name: "Exemplo Teste", kind: "ALUNO" as const }]]);
  const first = new Aliases(book, entries);
  const masked = first.mask("alunos com nome que começa com Exe");
  const marker = masked.match(/BUSCA_\d+/u)?.[0];
  assert.ok(marker);
  const next = new Aliases(book, entries);
  assert.equal(next.matchesName(next.token("first"), marker, true), true);
  assert.ok(!JSON.stringify([...book.ids]).includes("Exe"));
});

void it("returns only the typed fragment for local markers and refuses another conversation's markers", () => {
  const entries = new Map([
    ["a", { name: "Ana Teste", kind: "ALUNO" as const }],
    ["b", { name: "Ana Segunda", kind: "ALUNO" as const }],
  ]);
  const book = createAliasBook();
  const local = new Aliases(book, entries);
  const other = new Aliases(createAliasBook(), entries);
  for (const literal of ["aNA", "Inexistente"]) {
    const masked = local.mask("aluna " + literal);
    const marker = masked.match(/PESSOA_(?:AMBIGUA|NAO_LOCALIZADA)_\d+/u)?.[0];
    assert.ok(marker);
    assert.ok(!masked.includes(literal));
    assert.deepEqual(local.deliver(marker), { text: literal, unknown: [] });
    assert.deepEqual(other.deliver(marker), { text: "", unknown: [marker] });
    assert.equal(local.personRef(marker), undefined);
    assert.ok(!JSON.stringify([...book.ids]).includes(literal));
  }
});

void it("gives back the surname the person searched for, and never keeps it", () => {
  const entries = new Map([["a", { name: "Ana Teste", kind: "ALUNO" as const }]]);
  const book = createAliasBook();
  const local = new Aliases(book, entries);
  const marker = local.mask("Quem tem sobrenome Teste?").match(/BUSCA_\d+/u)?.[0];
  assert.ok(marker);
  assert.deepEqual(local.deliver("Uma pessoa com sobrenome " + marker), {
    text: "Uma pessoa com sobrenome Teste",
    unknown: [],
  });
  assert.ok(!JSON.stringify([...book.ids]).includes("Teste"));
  assert.deepEqual(new Aliases(book, entries).deliver(marker), { text: "esse nome", unknown: [] });
  const other = new Aliases(createAliasBook(), entries);
  assert.deepEqual(other.deliver(marker), { text: "", unknown: [marker] });
});

void it("uses only one matching option and preserves full names and unresolved choices", () => {
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["first", { name: "Ana Beatriz Silva", kind: "ALUNO" }],
      ["second", { name: "Ana Carla Silva", kind: "ALUNO" }],
      ["third", { name: "Ana Beatriz Lima", kind: "ALUNO" }],
      ["fourth", { name: "Carla Lima", kind: "ALUNO" }],
      ["fifth", { name: "Ana Beatriz Silva Costa", kind: "ALUNO" }],
    ]),
  );
  const first = people.token("first");
  const second = people.token("second");
  const offered = new Set([first, second]);
  assert.equal(people.mask("A Ana Beatriz.", offered), "A " + first + ".");
  assert.match(people.mask("Ana", offered), /PESSOA_AMBIGUA_/u);
  assert.match(people.mask("Lima", offered), /PESSOA_AMBIGUA_/u);
  assert.equal(people.mask("Ana Beatriz Lima", offered), people.token("third"));
  assert.match(people.mask("A Ana Beatriz."), /PESSOA_AMBIGUA_/u);
});
void it("never reads the word professor as the first name of a provisional record", () => {
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["a", { name: "Professor — a definir (turma da origem)", kind: "PROFESSOR" }],
      ["b", { name: "Professor on-line — a definir", kind: "PROFESSOR" }],
      ["c", { name: "Professor", kind: "PROFESSOR" }],
      ["d", { name: "Profa. Marina Teste", kind: "PROFESSOR" }],
      ["e", { name: "Breno Exemplo (turma a definir)", kind: "PROFESSOR" }],
      ["f", { name: "Responsável", kind: "RESPONSAVEL" }],
      ["g", { name: "Professor!", kind: "PROFESSOR" }],
    ]),
  );
  for (const phrase of [
    "um grafico de barras mostrando a receita por professor. Ideia é ligar professor -> turma -> alunos -> contratos",
    "Quantas turmas cada professor tem?",
    "Saldo por responsável e por professor",
    "Professor com mais alunos, e as aulas on-line a definir da turma",
  ])
    assert.equal(people.mask(phrase), phrase);
  assert.equal(
    people.mask("turmas de Professor — a definir (turma da origem)"),
    "turmas de " + people.token("a") + ")",
  );
  assert.equal(
    people.mask("turmas da professora Marina"),
    "turmas da professora " + people.token("d"),
  );
  assert.equal(people.mask("aulas de Profa. Marina Teste"), "aulas de " + people.token("d"));
  assert.equal(people.mask("aulas da profa. teste"), "aulas da profa. " + people.token("d"));
  assert.equal(people.mask("aulas de Breno"), "aulas de " + people.token("e"));
  assert.equal(people.containsName("total_breno"), true);
  assert.equal(people.containsName("receita_por_professor"), false);
  assert.equal(people.containsName("total_marina"), true);
});

void it("keeps an unmatched full name together without offering unrelated records", () => {
  const book = createAliasBook();
  const people = new Aliases(
    book,
    new Map([
      ["a", { name: "Bianca Almeida", kind: "ALUNO" }],
      ["b", { name: "Sofia Pereira", kind: "ALUNO" }],
    ]),
  );
  assert.match(
    people.mask("Quanto Bianca Pereira deve?"),
    /^Quanto PESSOA_NAO_LOCALIZADA_\d+ deve\?$/u,
  );
  assert.equal(book.mentions.size, 0);
  assert.match(people.mask("Bianca e Sofia"), /^ALUNO_\d+ e ALUNO_\d+$/u);
  assert.match(people.mask("Bianca Almeida"), /^ALUNO_\d+$/u);
});

void it("resolves a return to a previously named class without replacing stage codes", () => {
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["a", { name: "Z8-SEG-11:00", kind: "TURMA" }],
      ["b", { name: "Z8-QUA-10:00", kind: "TURMA" }],
    ]),
  );
  assert.equal(people.mask("Volte à Z8"), "Volte à Z8");
  const token = people.mask("Z8-SEG-11:00");
  assert.equal(people.mask("Volte à Z8"), "Volte à " + token);
  assert.equal(people.mask("Todas de Z8"), "Todas de Z8");
  people.mask("Z8-QUA-10:00");
  assert.match(people.mask("Volte à Z8"), /PESSOA_AMBIGUA_/u);
});

void it("turns short capitalized first-name fragments into masked prefix-only searches", () => {
  const book = createAliasBook();
  const entries = new Map([
    ["teacher", { name: "Profa. Letícia Pereira", kind: "PROFESSOR" as const }],
    ["student", { name: "Helena Costa", kind: "ALUNO" as const }],
    ["second", { name: "Gustavo Sousa", kind: "ALUNO" as const }],
    ["private:staff", { name: "Letícia Silva", kind: "COLABORADOR" as const }],
  ]);
  const aliases = new Aliases(book, entries);
  const masked = aliases.mask("A Lê vem hoje? E o Gusta?");
  assert.doesNotMatch(masked, /Lê|Gusta|PROFESSOR_|ALUNO_|COLABORADOR_/u);
  const [first, second] = masked.match(/BUSCA_\d+/gu) ?? [];
  assert.ok(first && second);
  const next = new Aliases(book, entries);
  assert.equal(next.matchesName(next.token("teacher"), first, true), true);
  assert.equal(next.matchesName(next.token("student"), first, false), false);
  assert.equal(next.matchesName(next.token("second"), second, false), true);
  assert.match(next.mask("professora Lê"), /^professora BUSCA_\d+/u);
  assert.equal(book.mentions.size, 0);
  assert.equal(next.deliver(next.token("private:staff")).text, "");
  assert.ok(!JSON.stringify([...book.ids]).includes("Gusta"));
});

void it("keeps ordinary words and exact names out of prefix search", () => {
  const aliases = new Aliases(
    createAliasBook(),
    new Map([
      ["first", { name: "Diana Lopes", kind: "ALUNO" }],
      ["other", { name: "Dionísio Brito", kind: "ALUNO" }],
      ["third", { name: "Dianael Oliveira", kind: "ALUNO" }],
    ]),
  );
  for (const phrase of ["O Dia da aula", "A di não vem", "Di houve aula?", "O dia da aula"])
    assert.equal(aliases.mask(phrase), phrase);
  assert.equal(aliases.mask("A Diana"), "A " + aliases.token("first"));
});

void it("distinguishes a teacher implied by class ownership from students with the same first name", () => {
  const entries = new Map<string, { name: string; kind: "ALUNO" | "PROFESSOR" }>([
    ["one", { name: "Daniel Ribeiro", kind: "ALUNO" }],
    ["two", { name: "Daniel Abreu", kind: "ALUNO" }],
  ]);
  const people = new Aliases(createAliasBook(), entries);
  const teacher = people.mask("o professor Daniel");
  assert.match(teacher, /Nenhum docente com esse nome|sem correspondência como PROFESSOR/u);
  assert.doesNotMatch(teacher, /ALUNO_\d|Daniel|PESSOA_AMBIGUA/u);
  for (const phrase of ["turma do Daniel", "as turmas do Daniel"]) {
    const question = people.mask(phrase);
    assert.match(question, /PESSOA_AMBIGUA_.*ALUNO_.*Nenhum docente com esse nome/u);
    assert.doesNotMatch(question, /Daniel/u);
  }
  assert.match(people.mask("o professor Inexistente"), /Nenhum docente com esse nome/u);
  assert.match(people.mask("a turma do Daniel tá aí?"), /Diga isso primeiro/u);
  assert.doesNotMatch(people.mask("qual a turma do Daniel?"), /Diga isso primeiro/u);
  assert.match(people.mask("a mensalidade do Daniel"), /PESSOA_AMBIGUA_/u);
  entries.set("teacher", { name: "Daniel Carvalho", kind: "PROFESSOR" });
  // With a teacher of that name the class may still be a student's, so every option stays.
  const both = people.mask("a turma do Daniel");
  assert.ok(both.includes(people.token("teacher")));
  assert.doesNotMatch(both, /Nenhum docente/u);
  assert.match(people.mask("a turma do aluno Daniel"), /PESSOA_AMBIGUA_/u);
});

const family = new Map<string, { name: string; kind: "ALUNO" | "PROFESSOR"; guardian?: string }>([
  ["ana", { name: "Ana Beatriz Moura", kind: "ALUNO", guardian: "mother" }],
  ["other", { name: "Ana Beatriz Lopes", kind: "ALUNO" }],
  ["brother", { name: "Bruno Moura", kind: "ALUNO", guardian: "mother" }],
  ["bruno", { name: "Bruno Rocha Moura", kind: "ALUNO", guardian: "someone" }],
  ["teacher", { name: "Beatriz Tavares", kind: "PROFESSOR" }],
  ["student", { name: "Beatriz Nunes", kind: "ALUNO" }],
]);

void it("finds the sibling by the guardian both have, and asks when nothing links them", () => {
  const people = new Aliases(createAliasBook(), family);
  const ana = people.mask("Ana Beatriz Moura");
  const settled = new Set([ana]);
  assert.equal(
    people.mask("e o irmão dela o Bruno?", { settled }),
    "e o irmão dela o " + people.token("brother") + "?",
  );
  assert.match(people.mask("e o Bruno?", { settled }), /PESSOA_AMBIGUA_/u);
  assert.match(people.mask("e o irmão dela o Bruno?"), /PESSOA_AMBIGUA_/u);
  assert.equal(people.mask("a turma da Ana Beatriz", { settled }), "a turma da " + ana);
});

void it("takes a full name as typed and the teacher of a class named by its code", () => {
  const people = new Aliases(createAliasBook(), family);
  assert.equal(people.mask("bruno moura veio?"), people.token("brother") + " veio?");
  assert.equal(people.mask("Na TC1 da Beatriz"), "Na TC1 da " + people.token("teacher"));
  assert.match(people.mask("a mensalidade da Beatriz"), /PESSOA_AMBIGUA_/u);
});

void it("says a surname nobody has is missing, in any case, without eating ordinary words", () => {
  const book = createAliasBook();
  const people = new Aliases(book, family);
  for (const name of ["Bruno Alves", "bruno souza", "Bruno Zanetti"])
    assert.match(people.mask("o " + name + " veio?"), /^o PESSOA_NAO_LOCALIZADA_\d+ veio\?$/u);
  assert.equal(book.mentions.size, 0);
  for (const rest of ["Sábado", "faltou", "hoje"])
    assert.match(people.mask("o Bruno " + rest), new RegExp("AMBIGUA_.*" + rest + "$", "u"));
});

void it("searches the name behind a nickname that does not open it, in lower case too", () => {
  const people = new Aliases(createAliasBook(), family);
  const marker = people.mask("rapidim a prof bia deu qtas horas").match(/BUSCA_\d+/u)?.[0];
  assert.ok(marker);
  assert.equal(people.matchesName(people.token("teacher"), marker, true), true);
  assert.equal(people.matchesName(people.token("bruno"), marker, true), false);
  assert.equal(people.deliver(marker).text, "bia");
  assert.equal(people.mask("a sala bela e o bel"), "a sala bela e o bel");
});

void it("shows a name without the brackets the model copied from the notes", () => {
  const people = new Aliases(createAliasBook(), family);
  const token = people.mask("Bruno Moura");
  assert.equal(people.deliver("Com [" + token + "].").text, "Com Bruno Moura.");
});

void it("offers each person once, even with several roles, and keeps every role once chosen", () => {
  const cpf = "12345678909";
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["one", { name: "Elisa Rocha", kind: "ALUNO" }],
      ["two", { name: "Elisa Cunha", kind: "ALUNO", cpf }],
      ["payer", { name: "Elisa Cunha", kind: "PAGADOR", cpf }],
    ]),
  );
  const asked = people.mask("matricula a Elisa");
  assert.match(asked, /entre ALUNO_\d+; ALUNO_\d+\]/u);
  assert.doesNotMatch(asked, /PAGADOR_|Mesma pessoa/u);
  assert.match(people.mask("a pagadora Elisa"), /^a pagadora \[Mesma pessoa/u);
  assert.match(people.mask("Elisa Cunha"), /^\[Mesma pessoa nos papéis ALUNO_\d+, PAGADOR_\d+\]$/u);
});
