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
import type { Lists } from "../../src/assistant/names/lists.js";
import { readLists } from "../../src/assistant/names/load.js";
import { plain } from "../../src/assistant/names/words.js";

type Sentence = {
  id: string;
  text: string;
  private: string[];
  registered: string[];
  kind: string;
};
type Outcome = { text: string; ms: number };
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

const percent = 100;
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
  for (const secret of [...sentence.private].toSorted((one, other) => other.length - one.length))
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
  const after = words(
    output.replaceAll(/\bPESSOA_AMBIGUA_\d+ \[[^\]]*\]|\bALUNO_\d+\b/gu, " "),
  ).filter((word) => !people.has(word));
  return before.join(" ") !== after.join(" ");
}
function timed(run: () => { text: string }): Outcome {
  const start = performance.now();
  const { text } = run();
  return { text, ms: performance.now() - start };
}

function aliases(people: string[]): Aliases {
  const entries = people.map(
    (name, index) => [String(index), { name, kind: "ALUNO" as const }] as const,
  );
  return new Aliases(createAliasBook(), new Map(entries));
}
const today =
  (people: string[]): Mask =>
  ({ text }) =>
    timed(() => ({ text: aliases(people).mask(text) }));
const inverted =
  (people: string[], lists: Lists): Mask =>
  ({ text }) =>
    timed(() => aliases(people).protect(text, { lists }));

type Measured = {
  rule: string;
  totals: Map<string, Totals>;
  failures: Failure[];
  middle: number;
  worst: number;
  first: number;
};
function measure(
  rule: string,
  { sentences, mask }: { sentences: Sentence[]; mask: Mask },
): Measured {
  const totals = new Map<string, Totals>();
  const failures: Failure[] = [];
  const times: number[] = [];
  for (const sentence of sentences) {
    const { id, kind, text } = sentence;
    const outcome = mask(sentence);
    times.push(outcome.ms);
    const remains = left(sentence, outcome.text);
    const leaked = remains.filter((list) => list.length > 0).length;
    const altered = sentence.private.length === 0 && spoiled(sentence, outcome.text);
    const total = totals.get(kind) ?? { sentences: 0, items: 0, leaked: 0, altered: 0 };
    totals.set(kind, {
      sentences: total.sentences + 1,
      items: total.items + sentence.private.length,
      leaked: total.leaked + leaked,
      altered: total.altered + Number(altered),
    });
    if (leaked > 0 || altered)
      failures.push({ rule, id, kind, text, output: outcome.text, left: remains.flat() });
  }
  return { rule, totals, failures, ...paced(times) };
}
/** The first sentence pays for what is compiled once, so it is told apart. */
function paced([first = 0, ...rest]: number[]): Pick<Measured, "middle" | "worst" | "first"> {
  const ordered = rest.toSorted((one, other) => one - other);
  return {
    first,
    middle: ordered[Math.floor(ordered.length / 2)] ?? 0,
    worst: ordered.at(-1) ?? 0,
  };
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
async function main(): Promise<void> {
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
  const lists = await readLists(option("--lists") ?? defaultLists);
  const people = [...new Set(sentences.flatMap((sentence) => sentence.registered))];
  const results = [
    measure("hoje", { sentences, mask: today(people) }),
    measure("nova", { sentences, mask: inverted(people, lists) }),
  ];
  const kinds = [...new Set(sentences.map(({ kind }) => kind))].toSorted();
  const lines = kinds.map((kind) => {
    const [before, after] = results.map(({ totals }) => totals.get(kind)!);
    const bad = kind === "comum" ? "altered" : "leaked";
    const of = kind === "comum" ? before!.sentences : before!.items;
    const share = (value: number): string =>
      `${String(value)} (${((percent * value) / of).toFixed(1)}%)`;
    return `| ${kind} | ${String(of)} | ${share(before![bad])} | ${share(after![bad])} |`;
  });
  const paces = results.map(
    ({ rule, middle, worst, first }) =>
      `${rule}: ms mediana ${middle.toFixed(2)}, pior ${worst.toFixed(2)}, primeira ${first.toFixed(2)}`,
  );
  process.stdout.write(
    ["| tipo | de | hoje | nova |", "| --- | --- | --- | --- |", ...lines, "", ...paces, ""].join(
      "\n",
    ),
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
await main();
