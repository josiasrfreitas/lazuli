/*
 * Builds the three lists the prototype reads, outside the repository:
 *
 *   tsx scripts/lapis-nomes/build-lists.ts <folder>
 *
 * Sources, none of them copied here because the repository is public:
 * - VERO, the Brazilian Hunspell dictionary of LibreOffice: LGPL-3.0 or MPL;
 * - SCOWL, the English dictionary of LibreOffice: permissive, with its notices;
 * - FrequencyWords (OpenSubtitles 2018): CC BY-SA 4.0;
 * - IBGE, Censo 2022, Nomes no Brasil: public statistics, to be cited.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { plain } from "./words.js";

const github = "https://raw.githubusercontent.com/";
const office = `${github}LibreOffice/dictionaries/master/`;
const subtitles = `${github}hermitdave/FrequencyWords/master/content/2018/`;
const census = "https://servicodados.ibge.gov.br/api/v3/nomes/2022/localidade/0/ranking/";
/** Seen at least this often in subtitles: the dictionary also holds words nobody writes. */
const attested = 3;
const commonEnglish = 12_000;
const pages = { nome: 500, sobrenome: 400 };
const atOnce = 4;

type Rule = { strip: string; add: string; when: RegExp };
type Affixes = { before: Map<string, Rule[]>; after: Map<string, Rule[]> };

async function source(
  folder: string,
  { name, url }: { name: string; url: string },
): Promise<string> {
  const path = join(folder, name);
  if (!existsSync(path)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${name}: ${String(response.status)}`);
    writeFileSync(path, await response.text());
  }
  return readFileSync(path, "utf8").replace(/^\uFEFF/u, "");
}
function affixes(text: string): Affixes {
  const found: Affixes = { before: new Map(), after: new Map() };
  for (const line of text.split("\n")) {
    const [kind, flag = "", strip = "", add = "", when = ""] = line.trim().split(/\s+/u);
    if ((kind !== "SFX" && kind !== "PFX") || !when) continue;
    const rules = kind === "SFX" ? found.after : found.before;
    const rule = {
      strip: strip === "0" ? "" : strip,
      add: (add.split("/")[0] ?? "").replace(/^0$/u, ""),
      when: new RegExp(kind === "SFX" ? `${when}$` : `^${when}`, "u"),
    };
    rules.set(flag, [...(rules.get(flag) ?? []), rule]);
  }
  return found;
}
function formsOf(line: string, { before, after }: Affixes): string[] {
  const [word = "", flags = ""] = (line.split("\t")[0] ?? "").trim().split("/");
  // A capital in the dictionary is a proper noun; Ý marks what it would never suggest.
  if (!word || word !== word.toLowerCase() || /[Ýý]/u.test(flags)) return [];
  const forms = [word];
  for (const flag of flags)
    for (const { strip, add, when } of after.get(flag) ?? [])
      if (word.endsWith(strip) && when.test(word))
        forms.push(word.slice(0, word.length - strip.length) + add);
  const heads = [...flags].flatMap((flag) => (before.get(flag) ?? []).map(({ add }) => add));
  return [...forms, ...heads.flatMap((head) => forms.map((form) => head + form))];
}
function counted(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split("\n")) {
    const [word, count] = line.trim().split(" ");
    if (word && count) counts.set(plain(word), (counts.get(plain(word)) ?? 0) + Number(count));
  }
  return counts;
}
/** Only the words people do write are kept, so millions of forms never pile up. */
function dictionary(
  { words, rules }: { words: string; rules: string },
  keep: (word: string) => boolean,
): Set<string> {
  const parsed = affixes(rules);
  const known = new Set<string>();
  for (const line of words.split("\n"))
    for (const form of formsOf(line, parsed))
      for (const part of form.split("-")) {
        const word = plain(part);
        if (/^\p{L}+$/u.test(word) && keep(word)) known.add(word);
      }
  return known;
}

type Named = { nome: string; frequencia: number };
async function page(address: string, tries = 3): Promise<Named[]> {
  const response = await fetch(address).catch(() => null);
  if (response?.ok) return ((await response.json()) as { items: Named[] }).items;
  if (tries === 0) throw new Error("IBGE did not answer");
  return page(address, tries - 1);
}
async function names(folder: string, kind: keyof typeof pages): Promise<string> {
  const path = join(folder, `ibge-${kind}.tsv`);
  if (existsSync(path)) return path;
  const rows: Named[] = [];
  for (let first = 1; first <= pages[kind]; first += atOnce) {
    const wanted = Array.from({ length: atOnce }, (_, index) => first + index);
    const found = await Promise.all(
      wanted.map((number) => page(`${census}${kind}?page=${String(number)}`)),
    );
    rows.push(...found.flat());
  }
  writeFileSync(
    path,
    rows.map((row) => `${plain(row.nome)}\t${String(row.frequencia)}\n`).join(""),
  );
  return path;
}

async function main(folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const read = (name: string, url: string): Promise<string> => source(folder, { name, url });
  const seen = counted(await read("pt-frequency.txt", `${subtitles}pt_br/pt_br_full.txt`));
  const english = (await read("en-frequency.txt", `${subtitles}en/en_50k.txt`)).split("\n");
  const common = new Set(english.slice(0, commonEnglish).map((line) => line.split(" ")[0]));
  const portuguese = dictionary(
    {
      words: await read("pt_BR.dic", `${office}pt_BR/pt_BR.dic`),
      rules: await read("pt_BR.aff", `${office}pt_BR/pt_BR.aff`),
    },
    (word) => (seen.get(word) ?? 0) >= attested,
  );
  const foreign = dictionary(
    {
      words: await read("en_US.dic", `${office}en/en_US.dic`),
      rules: await read("en_US.aff", `${office}en/en_US.aff`),
    },
    (word) => common.has(word),
  );
  const rows = [...new Set([...portuguese, ...foreign])]
    .sort()
    .map((word) => `${word}\t${String(portuguese.has(word) ? (seen.get(word) ?? 0) : 0)}\n`);
  writeFileSync(join(folder, "vocabulary.tsv"), rows.join(""));
  await names(folder, "nome");
  await names(folder, "sobrenome");
  process.stdout.write(
    `${String(portuguese.size)} Portuguese and ${String(foreign.size)} English words\n`,
  );
}

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Tell the folder of the lists");
await main(folder);
