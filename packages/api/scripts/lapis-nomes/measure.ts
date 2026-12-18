/*
 * Measures what each rule lets through and what it spoils, over invented sentences:
 *
 *   tsx scripts/lapis-nomes/measure.ts <sentences.jsonl> [--lists <folder>]
 *
 * Prints totals by kind only, never a sentence. `--show` writes the failing sentences to the file
 * it names, for developing the rule on the open set; the reserve is measured without it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import { Hider, type Person } from "./hide.js";
import { readLists } from "./lists.js";
import { plain } from "./words.js";

type Sentence = {
  id: string;
  text: string;
  private: string[];
  registered: string[];
  kind: string;
};
type Outcome = { text: string; corrected: number; ms: number };
type Mask = (sentence: Sentence) => Outcome;
type Failure = {
  rule: string;
  id: string;
  kind: string;
  text: string;
  output: string;
  left: string[];
};
type Totals = { sentences: number; items: number; leaked: number; altered: number };

const defaultLists = "/mnt/data/lazuli-365/nomes-listas";
/** Joining words and titles: they name nobody by themselves. */
const particles = new Set(
  "de da do das dos e n o a dona seu sr sra tia tio dr dra prof profa".split(" "),
);
const code = /\b(?:ALUNO|TERMO|PESSOA_[A-Z_]+|BUSCA)_\d+\b|\[[^\]]*\]/gu;

function words(text: string): string[] {
  return plain(text.normalize("NFKC")).match(/[\p{L}\p{N}]+/gu) ?? [];
}
function count(list: string[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const word of list) totals.set(word, (totals.get(word) ?? 0) + 1);
  return totals;
}
/** Words of a private span the output shows more often than the rest of the sentence does. */
function left(sentence: Sentence, output: string): string[][] {
  let rest = sentence.text;
  for (const secret of [...sentence.private].sort((a, b) => b.length - a.length))
    rest = rest.replace(secret, " ");
  const outside = count(words(rest));
  const shown = count(words(output.replaceAll(code, " ")));
  return sentence.private.map((secret) =>
    words(secret).filter(
      (word) => !particles.has(word) && (shown.get(word) ?? 0) > (outside.get(word) ?? 0),
    ),
  );
}
/** A registered person read as a code is what both rules are for: it spoils nothing. */
function spoiled(sentence: Sentence, output: string): boolean {
  const people = new Set(sentence.registered.flatMap((name) => words(name)));
  const before = words(sentence.text).filter((word) => !people.has(word));
  const after = words(output.replaceAll(/\bALUNO_\d+\b/gu, " ")).filter(
    (word) => !people.has(word),
  );
  return before.join(" ") !== after.join(" ");
}
function timed(run: () => { text: string; corrected?: object[] }): Outcome {
  const start = performance.now();
  const { text, corrected } = run();
  return { text, corrected: corrected?.length ?? 0, ms: performance.now() - start };
}

function today(people: string[]): Mask {
  return ({ text }) =>
    timed(() => {
      const entries = people.map(
        (name, index) => [String(index), { name, kind: "ALUNO" as const }] as const,
      );
      return { text: new Aliases(createAliasBook(), new Map(entries)).mask(text) };
    });
}
function inverted(people: string[], folder: string): Mask {
  const lists = readLists(folder);
  const registered: Person[] = people.map((name, index) => ({
    name,
    token: `ALUNO_${String(index + 1).padStart(3, "0")}`,
  }));
  return ({ text }) => timed(() => new Hider({ lists, people: registered }).mask(text));
}

function measure(rule: string, { sentences, mask }: { sentences: Sentence[]; mask: Mask }) {
  const totals = new Map<string, Totals>();
  const failures: Failure[] = [];
  const times: number[] = [];
  let corrected = 0;
  for (const sentence of sentences) {
    const outcome = mask(sentence);
    times.push(outcome.ms);
    corrected += outcome.corrected;
    const remains = left(sentence, outcome.text);
    const leaked = remains.filter((list) => list.length > 0).length;
    const altered = sentence.private.length === 0 && spoiled(sentence, outcome.text);
    const total = totals.get(sentence.kind) ?? { sentences: 0, items: 0, leaked: 0, altered: 0 };
    total.sentences++;
    total.items += sentence.private.length;
    total.leaked += leaked;
    total.altered += Number(altered);
    totals.set(sentence.kind, total);
    if (leaked > 0 || altered)
      failures.push({
        rule,
        id: sentence.id,
        kind: sentence.kind,
        text: sentence.text,
        output: outcome.text,
        left: remains.flat(),
      });
  }
  const ordered = times.slice(1).sort((a, b) => a - b);
  const worst = ordered.at(-1) ?? 0;
  const middle = ordered[Math.floor(ordered.length / 2)] ?? 0;
  return { rule, totals, failures, corrected, worst, middle, first: times[0] ?? 0 };
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}
/** The message of a broken line would quote it: only its number is told. */
function read(line: string, index: number): Sentence {
  try {
    return JSON.parse(line) as Sentence;
  } catch {
    throw new Error(`Line ${String(index + 1)} is not JSON`);
  }
}
function main(): void {
  const path = process.argv[2];
  if (!path) throw new Error("Tell the file of the sentences");
  const sentences = readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line, index) => read(line, index))
    // A first name with a surname may never pass; a first name alone has a tolerance.
    .map((sentence) =>
      sentence.kind === "nome" &&
      sentence.private.some(
        (secret) => words(secret).filter((word) => !particles.has(word)).length > 1,
      )
        ? { ...sentence, kind: "nome com sobrenome" }
        : sentence,
    );
  const people = [...new Set(sentences.flatMap((sentence) => sentence.registered))];
  const results = [
    measure("hoje", { sentences, mask: today(people) }),
    measure("nova", { sentences, mask: inverted(people, option("--lists") ?? defaultLists) }),
  ];
  const kinds = [...new Set(sentences.map(({ kind }) => kind))].sort();
  const table = kinds.map((kind) => {
    const [before, after] = results.map(({ totals }) => totals.get(kind)!);
    const bad = kind === "comum" ? "altered" : "leaked";
    const of = kind === "comum" ? before!.sentences : before!.items;
    const share = (value: number): string =>
      `${String(value)} (${((100 * value) / of).toFixed(1)}%)`;
    return { tipo: kind, de: of, hoje: share(before![bad]), nova: share(after![bad]) };
  });
  console.table(table);
  for (const { rule, corrected, middle, worst, first } of results)
    console.log(
      `${rule}: ms mediana ${middle.toFixed(2)}, pior ${worst.toFixed(2)}, primeira ${first.toFixed(2)}; palavras corrigidas ${String(corrected)}`,
    );
  const show = option("--show");
  if (show)
    writeFileSync(
      show,
      JSON.stringify(
        results.flatMap(({ failures }) => failures),
        null,
        1,
      ),
    );
}
main();
