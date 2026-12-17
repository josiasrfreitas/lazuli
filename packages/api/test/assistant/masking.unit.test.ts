import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";

const people = new Aliases(
  createAliasBook(),
  new Map([
    ["h", { name: "Maria A. Silva", kind: "ALUNO" }],
    ["a", { name: "Ana Carolina", kind: "ALUNO" }],
    ["b", { name: "Clara Sintética", kind: "ALUNO" }],
    ["c", { name: "Vitória Inventada", kind: "ALUNO" }],
    ["d", { name: "Rosa Fictícia", kind: "ALUNO" }],
    ["e", { name: "Li", kind: "INTERESSADO" }],
    ["f", { name: "Ana", kind: "INTERESSADO", maskOnly: true }],
    ["g", { name: "Luciana Ferraz", kind: "INTERESSADO", maskOnly: true }],
  ]),
);

// Brackets mark only the private span. Every surrounding word must survive.
const privatePhrases = [
  "Quais interessados têm sobrenome [Dias]?",
  "nome com [dias]?",
  "sobrenome [Hoje]?",
  "nome com [A]?",
  "A aluna [Ana Carolina] passou de ano?",
  "a aluna [ana carolina] compareceu ontem?",
  "a aluna [Ana Carolina] recebeu material?",
  "a aluna [Ana Carolina] conseguiu acompanhar?",
  "a aluna [Marina Alencar] passou de ano?",
  "a aluna [marina alencar] compareceu ontem?",
  "a aluna [Marina Alencar] recebeu material?",
  "quando vem a interessada [mariana ferraz]?",
  "quando vem a interessada [MARIANA FERRAZ]?",
  "quando vem a interessada [MaRiAnA Ferraz]?",
  "quais interessados têm contato de nome com [Luciana Ferraz]?",
  "quais interessados têm contato de nome com [luciana de abreu]?",
  "nome com [lu] em dezembro",
  "sobrenome [dos santos]?",
  "o contato é [ana]?",
  "o contato é [luciana ferraz]?",
  "contato com [bia leme] hoje",
  "o contato é [li]?",
  "interessada [li] vem hoje?",
  "aluna [lu] tem aula?",
  "negociador [desconhecido] fez quantos acordos?",
  "negociadora [lina das flores] fez quantos acordos?",
  "responsável [noé vieira] tem saldo?",
  "qual turma da aluna [ana ferraz]?",
  "a aluna [ana ferraz] tem aula?",
  "a aluna [mariana abreu] tem aula?",
  "a professora [lúcia d'ávila] faltou?",
  "aluno [joão-pedro costa] faltou ontem?",
  "estudante [rosa] saiu?",
  "interessado [kai] em março",
  "contato [11 • 98765 • 4321]?",
  "telefone [+55 (11) 98765-4321] hoje",
  "ligue para [11·98765·4321] amanhã",
  "qual aluno tem e-mail [exemplo@teste.invalid]?",
];
const ordinaryPhrases = [
  "Quanto a escola recebeu?",
  "Quanto a turma deve para a escola?",
  "Uma resposta clara é uma vitória no quadro rosa.",
  "explique de forma clara",
  "li o relatório de ontem",
  "quem é o professor da turma?",
  "qual aluno tem mais faltas?",
  "a aluna está ativa?",
  "há aluno sem material?",
  "qual o valor por aluno ativo?",
  "qual professor deu aula hoje?",
  "o professor titular está em aula?",
  "quantos alunos por professor em março?",
  "o responsável pelo pagamento é o pagador?",
  "quem é o responsável da turma?",
  "qual o saldo do pagador no mês?",
  "o negociador fez quantos acordos?",
  "quando vem a turma de sábado?",
  "quando vem a interessada?",
  "o interessado tem contrato?",
  "qual é o nome do aluno?",
  "o contato é da escola?",
  "paguei R$ 12.345,67 em 15/12/2026",
  "compare r18 e r20 em 2026-12-17",
  "tem aluno com contrato vencido?",
  "qual aluno precisa de material?",
  "contato com a turma hoje",
];

void it("hides private spans without removing the surrounding question", () => {
  assert.match(people.mask("o contato é ana?"), /^o contato é PESSOA_NAO_LOCALIZADA_\d+\?$/u);
  const failures = privatePhrases.filter((phrase) => {
    const [before, literal, after] = phrase.split(/\[|\]/u);
    const masked = people.mask(before! + literal! + after!);
    const middle = masked.slice(before!.length, masked.length - after!.length);
    return (
      !masked.startsWith(before!) ||
      !masked.endsWith(after!) ||
      !/^(?:[A-Z_]+_\d+|\[contato não localizado\])$/u.test(middle)
    );
  });
  assert.deepEqual(failures, []);
});

void it("keeps ordinary phrases intact even when common words are also names", () => {
  assert.deepEqual(
    ordinaryPhrases.filter((phrase) => people.mask(phrase) !== phrase),
    [],
  );
});

void it("protects explicit searches even for ordinary words absent from the directory", () => {
  assert.match(
    people.mask("Quais interessados têm sobrenome Dias?"),
    /^Quais interessados têm sobrenome BUSCA_\d+\?$/u,
  );
});

void it("uses the longest known name and preserves the rest of the question", () => {
  assert.equal(
    people.mask("A aluna Ana Carolina passou de ano?"),
    "A aluna " + people.token("a") + " passou de ano?",
  );
});
