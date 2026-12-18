/*
 * A harder look than the sentences: names drawn from the census, as often as people have them, in
 * plain templates. Prints totals only.
 *
 *   tsx scripts/lapis-nomes/stress.ts [folder of the lists]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { readLists } from "../../src/assistant/names/load.js";
import { doubtful, plain } from "../../src/assistant/names/words.js";

const folder = process.argv[2] ?? "/mnt/data/lazuli-365/nomes-listas";
const draws = 4000;
const seed = 17;
const multiplier = 48_271;
const modulus = 2_147_483_647;
const shown = 40;
const percent = 100;
const templates = [
  (name: string) => `${name} já pagou dezembro?`,
  (name: string) => `o boleto que a mãe de ${name} pediu saiu?`,
  (name: string) => `quantas faltas ${name} tem`,
  (name: string) => `muda o horário com ${name} amanhã`,
  (name: string) => `no sábado ${name} não vem`,
];
/** Repeatable, so two runs of the same rule agree. */
function random(start: number): () => number {
  let state = start;
  return () => {
    state = (state * multiplier) % modulus;
    return state / modulus;
  };
}
type Drawer = () => string;
function drawer(file: string, next: () => number): Drawer {
  const rows = readFileSync(path.join(folder, file), "utf8").trim().split("\n");
  const sums: [string, number][] = [];
  let total = 0;
  for (const row of rows) {
    const [name = "", count] = row.split("\t");
    total += Number(count);
    sums.push([name, total]);
  }
  return () => {
    const wanted = next() * total;
    let low = 0;
    let high = sums.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (sums[middle]![1] < wanted) low = middle + 1;
      else high = middle;
    }
    return sums[low]![0];
  };
}
const lists = await readLists(folder);
const nobody = new Aliases(createAliasBook(), new Map());
const next = random(seed);
const first = drawer("ibge-nome.tsv", next);
const last = drawer("ibge-sobrenome.tsv", next);
function leaks(names: string[][]): { share: string; words: string } {
  const left = new Map<string, number>();
  let leaked = 0;
  for (const [index, parts] of names.entries()) {
    const sentence = templates[index % templates.length]!(parts.join(" "));
    const outside = templates[index % templates.length]!("");
    const output = plain(nobody.protect(sentence, { lists }).text).split(/[^\p{L}]+/u);
    const usual = new Set(plain(outside).split(/[^\p{L}]+/u));
    const bad = parts.filter((part) => output.includes(part) && !usual.has(part));
    if (bad.length > 0) leaked++;
    for (const word of bad) left.set(word, (left.get(word) ?? 0) + 1);
  }
  const worst = [...left].toSorted((one, other) => other[1] - one[1]).slice(0, shown);
  return {
    share: `${((percent * leaked) / names.length).toFixed(2)}%`,
    words: worst.map(([word, times]) => `${word} ${String(times)}`).join(", "),
  };
}
const many = (make: () => string[]): string[][] => Array.from({ length: draws }, make);
const alone = many(() => [first()]);
const reports = {
  "primeiro nome": leaks(alone),
  "sem os ambíguos": leaks(alone.filter(([name]) => !doubtful.has(name!))),
  "nome e sobrenome": leaks(many(() => [first(), last()])),
  "nome e dois sobrenomes": leaks(many(() => [first(), last(), last()])),
  "sobrenome sozinho": leaks(many(() => [last()])),
};
for (const [kind, { share, words }] of Object.entries(reports))
  process.stdout.write(`${kind}: ${share} | ${words}\n`);
