import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";

const people = new Aliases(
  createAliasBook(),
  new Map([
    ["a", { name: "Ana Carolina", kind: "ALUNO" }],
    ["b", { name: "Maria Beatriz de Fagundes Souza", kind: "ALUNO" }],
    ["c", { name: "Rosa Fictícia", kind: "ALUNO" }],
    ["d", { name: "Pedro Modelo", kind: "PROFESSOR" }],
  ]),
  new Set(["essentials", "upper", "intermediate", "kids"]),
);
const student = people.token("a");
const unknown = String.raw`PESSOA_NAO_LOCALIZADA_\d+`;

void it("hides a registered name followed by a surname of somebody else", () => {
  for (const [question, shape] of [
    ["A aluna Ana Carolina Prates tem aula?", `A aluna ${unknown} tem aula?`],
    ["ana carolina Prates está matriculada?", `${unknown} está matriculada?`],
    ["a Ana Carolina de Abreu Prates faltou?", `a ${unknown} faltou?`],
    ["a Ana Carolina dos Santos faltou?", `a ${unknown} faltou?`],
    ["a Ana Prates faltou?", `a ${unknown} faltou?`],
    ["a Ana Carolina D'Ávila faltou?", `a ${unknown} faltou?`],
    ["a Ana Carolina-Prates faltou?", `a ${unknown} faltou?`],
    ["o professor Pedro Prates faltou?", `o professor ${unknown} faltou?`],
  ] as const) {
    const masked = people.mask(question);
    assert.match(masked, new RegExp("^" + shape.replaceAll("?", String.raw`\?`) + "$", "u"));
    assert.equal(people.deliver(masked).text, question);
  }
});

void it("still finds the person when the next word is not a surname", () => {
  for (const rest of [
    "deve quanto?",
    "Essentials 1",
    "Upper Intermediate pagou?",
    "do Kids pagou?",
    "Level 3 pagou?",
    "Pix ou boleto?",
    "Dezembro está pago?",
    "de dezembro",
    "da turma de sábado",
    "da Turma A pagou?",
    "da Sala 2",
    "Fez a prova?",
    "Fechou acordo?",
    "e Pedro Modelo",
    "CPF",
  ])
    assert.ok(people.mask("Ana Carolina " + rest).startsWith(student + " "), rest);
  assert.ok(people.mask("Ana Carolina, Prates").startsWith(student + ","));
  assert.ok(people.mask("Ana Carolina. Quanto deve?").startsWith(student + "."));
  // A part of her own name, in another order.
  assert.match(people.mask("Fagundes Beatriz"), /^ALUNO_\d+ /u);
  assert.equal(people.mask("no quadro rosa Grande"), "no quadro rosa Grande");
});

void it("still finds the person written before a class", () => {
  const mixed = new Aliases(
    createAliasBook(),
    new Map([
      ["a", { name: "Ana Carolina", kind: "ALUNO" as const }],
      ["class", { name: "Sabatina Manhã", kind: "TURMA" as const }],
    ]),
  );
  assert.match(mixed.mask("Ana Carolina Sabatina Manhã"), /^ALUNO_\d+ TURMA_\d+$/u);
});

void it("keeps the question written after the name of a negotiator", () => {
  for (const [name, rest] of [
    ["Fulano", "fez quantos acordos?"],
    ["Fulano de Tal", "renegociou quanto em março?"],
    ["desconhecido", "fez quantos acordos?"],
    ["lina das flores", "fechou quantos acordos?"],
    ["Beltrano", "tem acordo em atraso?"],
    ["Beltrano Abreu", "com mais acordos"],
  ] as const) {
    const masked = people.mask(`negociador ${name} ${rest}`);
    assert.match(masked, new RegExp(`^negociador ${unknown} `, "u"));
    assert.ok(masked.endsWith(" " + rest), masked);
  }
  for (const [question, shape] of [
    ["negociador Bruno de abreu fez quantos acordos?", `${unknown} fez quantos acordos`],
    ["negociador bruno abreu fez quantos acordos?", `${unknown} fez quantos acordos`],
    ["negociador Fulano fez acordo com Lina Prado?", `${unknown} fez acordo com ${unknown}`],
    ["negociador fulano fez acordo com lina prado?", `${unknown} fez acordo com ${unknown}`],
    ["negociador Fulano atendeu lina?", `${unknown} atendeu ${unknown}`],
    ["negociador Fulano fez acordo da lina?", `${unknown} fez acordo da ${unknown}`],
    ["negociador Fulano tem acordo com Ana Carolina?", `${unknown} tem acordo com ${student}`],
  ] as const) {
    const masked = people.mask(question);
    assert.match(masked, new RegExp(`^negociador ${shape}\\?$`, "u"));
    assert.equal(people.deliver(masked).text, question);
  }
  for (const question of [
    "o negociador fez quantos acordos?",
    "qual negociador com mais acordos?",
    "quem é o negociador do acordo?",
  ])
    assert.equal(people.mask(question), question);
});

void it("hides a phone written with bullets and keeps lists, dates and amounts", () => {
  for (const phone of [
    "11 • 98765 • 4321",
    "11·98765·4321",
    "(11) 98765 · 4321",
    "+55 • 11 • 98765 • 4321",
    "98765•4321",
    "(82) 3333 • 4444",
    "11 • 98765-4321",
  ])
    assert.equal(
      people.mask(`ligue para ${phone} hoje`),
      "ligue para [contato não localizado] hoje",
    );
  for (const text of [
    "• 10 alunos • 20 alunos",
    "1 • 2 • 3 • 4 • 5 • 6 • 7 • 8",
    "10 • 20 • 30 • 40",
    "2025 • 2026",
    "30 • 1200 • 1500",
    "R$ 1.200,00 • R$ 98.765,00",
    "15/12/2026 • 16/12/2026",
    "2026-12-15 · 2026-12-16",
    "turma A · 12 alunos · 2026",
  ])
    assert.equal(people.mask(text), text);
});

void it("reads hostile text quickly", () => {
  const size = 2000;
  for (const text of [
    "55" + " ".repeat(997) + "11" + " ".repeat(998) + "•",
    "5".repeat(size) + "•",
    "55 ".repeat(size / 3) + "•",
    "11 • ".repeat(size / 5),
    "(11) ".repeat(size / 5) + "•",
    "negociador " + "de ".repeat(size / 3),
    "negociador " + "a-".repeat(size / 2),
    "Ana Carolina" + " Prates".repeat(size / 7),
  ]) {
    // The best of a few runs: the machine may be busy, the pattern may not be slow.
    const runs = Array.from({ length: 5 }, () => {
      const start = performance.now();
      people.mask(text);
      return performance.now() - start;
    });
    const took = Math.min(...runs);
    assert.ok(took < 20, `${text.slice(0, 14)} ${String(took)}`);
  }
});
