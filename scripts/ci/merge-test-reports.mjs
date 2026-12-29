// Joins what the parallel parts of the tests of some tiers reported, in the same places where a
// single run would have written it, and fails unless every test file of the repository ran once.
// Usage: node scripts/ci/merge-test-reports.mjs <directory with one subdirectory per part> <tier>...
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { listTestFiles } from "../lib/test-files.mjs";

const [input, ...tiers] = process.argv.slice(2);
if (!input || !existsSync(input) || tiers.length === 0) {
  process.stderr.write(
    "Usage: node scripts/ci/merge-test-reports.mjs <directory of the parts> <tier>...\n",
  );
  process.exit(2);
}

const parts = readdirSync(input)
  .toSorted()
  .map((name) => path.join(input, name));
const packages = ["apps", "packages", "tooling"]
  .filter((root) => existsSync(root))
  .flatMap((root) => readdirSync(root).map((name) => path.posix.join(root, name)));

const problems = [];
const summary = [
  "| Pacote | Tipo | Arquivos | Testes | Pulados | Falhas |",
  "| --- | --- | ---: | ---: | ---: | ---: |",
];
for (const directory of packages)
  for (const tier of tiers) {
    const expected = listTestFiles(directory, tier).map((file) => file.split(path.sep).join("/"));
    if (expected.length === 0) continue;
    const reports = readParts(directory, tier);
    const records = join(reports, "records");
    const cases = join(reports, "cases");
    const files = checkFiles({ directory, records, expected });
    write(records, directory, "reports", "files", `${tier}.jsonl`);
    write(
      `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n${cases}</testsuites>\n`,
      directory,
      "reports",
      "junit",
      `${tier}.xml`,
    );
    // LCOV allows several records of one source file; its readers add their hits.
    write(join(reports, "coverage"), directory, "coverage", tier, "lcov.info");
    summary.push(
      `| ${directory} | ${tier} | ${files} de ${expected.length} | ${count(cases, /<testcase\b/gu)} | ${count(cases, /<skipped\b/gu)} | ${count(cases, /<failure\b/gu)} |`,
    );
  }

const text = `${[...summary, "", ...problems.map((problem) => `- ${problem}`)].join("\n")}\n`;
process.stdout.write(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
if (problems.length > 0) process.exitCode = 1;

/** What each part wrote for a tier of a package; a part without files of it wrote nothing. */
function readParts(directory, tier) {
  return parts.flatMap((part) => {
    const read = (...segments) => {
      const file = path.join(part, directory, ...segments);
      return existsSync(file) ? readFileSync(file, "utf8") : "";
    };
    const records = read("reports", "files", `${tier}.jsonl`);
    const junit = read("reports", "junit", `${tier}.xml`);
    const coverage = read("coverage", tier, "lcov.info");
    if (!records && !junit && !coverage) return [];
    const name = `${directory}, ${tier}, ${path.basename(part)}`;
    const cases = /<testsuites>\n?([\s\S]*)<\/testsuites>\s*$/u.exec(junit)?.[1];
    if (!cases?.includes("<testcase")) problems.push(`${name}: relatório JUnit incompleto.`);
    // A test that loads no source of the package leaves only the header.
    if (!/(?:end_of_record|^TN:)\s*$/u.test(coverage))
      problems.push(`${name}: cobertura incompleta.`);
    return [{ records, cases: cases ?? "", coverage }];
  });
}

function join(reports, kind) {
  return reports.map((report) => report[kind]).join("");
}

function write(contents, ...segments) {
  const target = path.join(...segments);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function checkFiles({ directory, records, expected }) {
  const ran = records
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line).file);
  for (const file of expected) {
    const times = ran.filter((name) => name === file).length;
    if (times !== 1) problems.push(`${directory}/${file} rodou ${times} vezes, e não uma.`);
  }
  for (const file of new Set(ran))
    if (!expected.includes(file)) problems.push(`${directory}/${file} rodou e não existe.`);
  return new Set(ran).size;
}

function count(contents, pattern) {
  return contents.match(pattern)?.length ?? 0;
}
