import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { Hider } from "../../scripts/lapis-nomes/hide.js";
import { readLists } from "../../scripts/lapis-nomes/lists.js";

/* A tiny stand-in for the lists, which are built outside the repository. */
const folder = mkdtempSync(join(tmpdir(), "names-"));
const vocabulary =
  "escreve uma mensagem sobre o saiu hoje de forma deve aula mais conta veio alta horta pagou liga rua escola";
writeFileSync(
  join(folder, "vocabulary.tsv"),
  vocabulary
    .split(" ")
    .map((word) => `${word}\t9000\n`)
    .join(""),
);
writeFileSync(join(folder, "ibge-nome.tsv"), "clara\t400000\nana\t3000000\nrosa\t300000\n");
writeFileSync(join(folder, "ibge-sobrenome.tsv"), "dias\t900000\nprates\t20000\nhorta\t2000\n");
after(() => rmSync(folder, { recursive: true }));

const lists = readLists(folder);
const people = [{ name: "Ana Carolina Lima", token: "ALUNO_001" }];
const hider = new Hider({ lists, people });
const masked = (text: string): string => new Hider({ lists, people }).mask(text).text;

void it("hides what it does not know and tells what it hid", () => {
  const { text, hidden } = hider.mask("escreve uma mensagem pro seu Jorge sobre a parcela");
  assert.equal(text, "escreve uma mensagem pro seu TERMO_001 sobre a parcela");
  assert.deepEqual(hidden, [{ literal: "Jorge", code: "TERMO_001", kind: "term" }]);
  assert.equal(hider.mask("jorge deve?").text, "TERMO_001 deve?");
});

void it("reads a registered person, but not one with another surname", () => {
  assert.equal(masked("Ana Carolina pagou?"), "ALUNO_001 pagou?");
  assert.equal(masked("Ana Carolina Prates pagou?"), "TERMO_001 pagou?");
});

void it("hides a common word only when something says it is a name", () => {
  for (const text of ["de forma clara", "a clara saiu hoje", "a conta de luz veio alta", "a horta"])
    assert.equal(masked(text), text);
  assert.equal(masked("clara dias deve"), "TERMO_001 deve");
  assert.equal(masked("a mãe da clara"), "a mãe da TERMO_001");
  assert.equal(masked("liga pra rosa"), "liga pra TERMO_001");
  assert.equal(masked("ana horta"), "TERMO_001");
});

void it("corrects a word of the school and leaves a released word alone", () => {
  assert.equal(masked("matricla hoje"), "matricula hoje");
  const free = new Hider({ lists, people, released: new Set(["boletao"]) });
  assert.equal(free.mask("boletão hoje").text, "boletão hoje");
});

void it("hides contacts and addresses, and keeps dates, amounts and places", () => {
  const contact = "[contato não localizado]";
  for (const text of [
    "joana (arroba) exemplo.com",
    "@joana_silva",
    "(82) 90000-1234",
    "82 • 90000 • 1234",
    "000.111.222-33",
    "zero zero um dois três quatro cinco",
    "av fernandes lima 1200 apto 302",
    "rua das flores",
  ])
    assert.equal(masked(text), contact);
  for (const text of ["01/2026 02/2026 03/2026", "R$ 1.234.567,89", "2025 2026", "a rua da escola"])
    assert.equal(masked(text), text);
});

void it("reads a hostile text quickly", () => {
  for (const text of ["@".repeat(4000), "a.".repeat(2000) + " arroba", "5".repeat(4000) + "x"]) {
    const start = performance.now();
    masked(text);
    // Wide on purpose: a pattern that goes back at every step took twenty seconds.
    assert.ok(performance.now() - start < 1000, text.slice(0, 4));
  }
});
