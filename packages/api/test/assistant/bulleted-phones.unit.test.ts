import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases, bulletedPhone, createAliasBook } from "../../src/assistant/aliases.js";

const people = new Aliases(
  createAliasBook(),
  new Map([["a", { name: "Ana Carolina", kind: "ALUNO" }]]),
);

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

const hostile = [
  (size: number): string => "55" + " ".repeat(size / 2) + "11" + " ".repeat(size / 2) + "•",
  (size: number): string => "5".repeat(size) + "•",
  (size: number): string => "55 ".repeat(size / 3) + "•",
  (size: number): string => "11 • ".repeat(size / 5),
  (size: number): string => "(11) ".repeat(size / 5) + "•",
];
/** The best of a few runs: the machine may be busy, the pattern may not be slow. */
function timeOf(text: string): number {
  const runs = Array.from({ length: 5 }, () => {
    const start = performance.now();
    text.replaceAll(bulletedPhone, "");
    return performance.now() - start;
  });
  return Math.min(...runs);
}

// The time of a runner varies; how it grows with the text does not. Four times the text may take
// about four times as long, never the sixteen times of a pattern that reads it again at each step.
void it("reads hostile text in time that grows with its length", () => {
  for (const make of hostile) {
    const small = timeOf(make(15_000));
    const large = timeOf(make(60_000));
    assert.ok(large < 8 * small + 1, `${make(15).trim()} ${String(small)} → ${String(large)}`);
  }
});
