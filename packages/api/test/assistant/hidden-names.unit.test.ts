import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, it } from "node:test";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { nameListsFolder } from "../../src/assistant/config.js";
import { listFiles, readLists, readOnce, storedLists } from "../../src/assistant/names/load.js";
import { listPackage, packLists, readPackage, sha256 } from "../../src/assistant/names/package.js";
import { lists } from "../support/name-lists.js";

const contact = "[contato não localizado]";
const people = (): Aliases =>
  new Aliases(
    createAliasBook(),
    new Map([
      ["a", { name: "Ana Carolina Lima", kind: "ALUNO" }],
      ["t", { name: "KIDS-SEG-14:00", kind: "TURMA" }],
    ]),
  );
const masked = (text: string): string => people().protect(text, { lists }).text;

void it("hides what it does not know, tells what it hid and puts it back in the answer", () => {
  const school = people();
  const { text, hidden } = school.protect("escreve uma mensagem pro seu Jorge sobre a parcela", {
    lists,
  });
  assert.equal(text, "escreve uma mensagem pro seu TERMO_001 sobre a parcela");
  assert.deepEqual(hidden, [{ text: "Jorge", releasable: true }]);
  assert.equal(school.protect("jorge deve?", { lists }).text, "TERMO_001 deve?");
  assert.deepEqual(school.deliver("TERMO_001 deve"), { text: "jorge deve", unknown: [] });
  assert.deepEqual(school.deliver("TERMO_999 deve").unknown, ["TERMO_999"]);
});

void it("still reads a registered person, with and without another surname", () => {
  assert.equal(masked("Ana Carolina pagou?"), "ALUNO_001 pagou?");
  assert.equal(masked("Ana Carolina Prates pagou?"), "ALUNO_001 TERMO_002 pagou?");
  assert.equal(masked("ana horta deve"), "ALUNO_001 TERMO_002 deve");
  assert.equal(masked("KIDS-SEG-14:00 hoje"), "TURMA_001 hoje");
});

void it("hides a common word only when something says it is a name", () => {
  for (const text of ["de forma clara", "a clara saiu hoje", "a conta de luz veio alta", "a horta"])
    assert.equal(masked(text), text);
  assert.equal(masked("clara dias deve"), "TERMO_001 deve");
  assert.equal(masked("a mãe da clara"), "a mãe da TERMO_001");
  assert.equal(masked("liga pra rosa"), "liga pra TERMO_001");
});

void it("takes the particle and the surname that go on with a hidden name", () => {
  assert.equal(masked("Kauê da luz deve"), "TERMO_001 deve");
  assert.equal(masked("clara da luz deve"), "TERMO_001 deve");
  assert.equal(masked("Kauê da turma deve"), "TERMO_001 da turma deve");
});

void it("leaves a slip in a word of the school as it was written", () => {
  assert.equal(masked("matricla hoje"), "matricla hoje");
});

void it("lets a term through only after it was hidden as one, and only here", () => {
  const school = people();
  const question = "quermesse hoje sobre Jorge, 82 90000-1234, rua das flores";
  const release = (...words: string[]): string =>
    school.protect(question, { lists, release: words }).text;
  for (const word of ["82 90000-1234", "rua das flores", "flores", "outra"])
    assert.throws(() => release(word), /release_refused/u, word);
  assert.match(release("JORGE"), /^TERMO_\d+ hoje sobre Jorge, /u);
  // Once released, it stays so; the conversation keeps a key, never the word.
  assert.match(school.protect("jorge deve", { lists }).text, /^jorge deve$/u);
  assert.equal(masked("jorge deve"), "TERMO_001 deve");
  assert.doesNotMatch(JSON.stringify([...school.book.released]), /jorge/iu);
});

void it("never lets a registered person through", () => {
  assert.throws(
    () => people().protect("Ana Carolina deve", { lists, release: ["Ana Carolina"] }),
    /release_refused/u,
  );
});

void it("hides contacts, addresses, documents, accounts and dates of birth", () => {
  for (const text of [
    "joana (arroba) exemplo.com",
    "@joana_silva",
    "(82) 90000-1234",
    "82 • 90000 • 1234",
    "000.111.222-33",
    "***.111.222-**",
    "zero zero um dois três quatro cinco",
    "av fernandes lima 1200 apto 302",
    "rua das flores",
    "123456-7",
  ])
    assert.equal(masked(text), contact);
  for (const [text, output] of [
    ["rg 12 345 67", `rg ${contact}`],
    ["passaporte FG123456", `passaporte ${contact}`],
    ["identidade 0000456 SSP/AL", `identidade ${contact} ${contact}`],
    ["conta 4321", `conta ${contact}`],
    ["cartão final 2026", `cartão final ${contact}`],
    ["final 9876", `final ${contact}`],
    ["data de nascimento 12/03/2010", `data de nascimento ${contact}`],
    ["nascimento em 5 de março de 2012", `nascimento em ${contact}`],
  ] as const)
    assert.equal(masked(text), output);
});

void it("keeps periods, amounts, classes and places", () => {
  for (const text of [
    "R$ 1.234.567,89",
    "a rua da escola",
    "quanto entrou em conta em 2026",
    "sem CPF em 2026.1",
    "notas finais de 2026",
    "saldo final 1500",
    "conta 1500 reais",
    "cartão 12 parcelas",
    "nascidos entre 01/01/2010 e 31/12/2012",
  ])
    assert.equal(masked(text), text);
});

void it("reads a hostile text quickly", () => {
  for (const text of [
    "@".repeat(1000),
    "a.".repeat(500) + " arroba",
    "5".repeat(999) + "x",
    "cpf ".repeat(250),
    "1 ".repeat(500),
    "final em ".repeat(110),
    "nasc ".repeat(200),
    "Escolha entre ".repeat(70),
    "[".repeat(1000),
  ]) {
    const start = performance.now();
    masked(text);
    // Wide on purpose: a pattern that goes back at every step took twenty seconds.
    assert.ok(performance.now() - start < 1000, text.slice(0, 8));
  }
});

void it("refuses to read without whole lists", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "names-"));
  after(() => rmSync(folder, { recursive: true }));
  const refused = { message: "names_unavailable" };
  await assert.rejects(readLists(folder), refused);
  for (const { file } of Object.values(listFiles))
    writeFileSync(path.join(folder, file), "clara\t400000\n");
  await assert.rejects(readLists(folder), refused);
});

const many = (count: number): string =>
  Array.from({ length: count }, (_row, index) => `w${String(index)}\t9\n`).join("");
void it("reads the stored package once, after checking its hash, and tries again after a failure", async () => {
  const bytes = packLists({
    vocabulary: many(listFiles.vocabulary.rows),
    first: many(listFiles.first.rows),
    last: many(listFiles.last.rows),
  });
  const file = { bytes, contentType: "application/gzip" };
  const asked: object[] = [];
  let answer: (signal?: AbortSignal) => Promise<typeof file> = () =>
    Promise.reject(new Error("S3 is away"));
  let expected = sha256(bytes);
  const storage = {
    bucket: "private",
    read: (reference: object, { signal }: { signal?: AbortSignal } = {}) => {
      asked.push(reference);
      return answer(signal);
    },
  };
  const read = (): ReturnType<typeof readPackage> =>
    readPackage({ storage: () => storage, sha256: expected, time: 20 });
  const names = readOnce(() => storedLists(read));
  const refused = { message: "names_unavailable" };

  assert.equal(await read(), "package_unreadable");
  await assert.rejects(names(), refused);
  answer = (signal) =>
    new Promise((_resolve, reject) => {
      // Keeps the process alive while the signal, which does not, runs out.
      const alive = setTimeout(reject, 1000);
      signal?.addEventListener("abort", () => {
        clearTimeout(alive);
        reject(new Error("aborted"));
      });
    });
  assert.equal(await read(), "package_timeout");
  await assert.rejects(names(), refused);
  answer = () => Promise.resolve(file);
  expected = listPackage.sha256;
  assert.equal(await read(), "package_altered");
  await assert.rejects(names(), refused);

  expected = sha256(bytes);
  asked.length = 0;
  const [first, second] = await Promise.all([names(), names()]);
  assert.equal(first, second);
  assert.equal(await names(), first);
  assert.deepEqual(asked, [{ bucket: "private", key: listPackage.key }]);
});

void it("never reads a folder in production", (context) => {
  context.mock.property(process, "env", {
    NODE_ENV: "production",
    ASSISTANT_NAME_LISTS_DIR: "/lists",
  });
  assert.equal(nameListsFolder(), null);
});
