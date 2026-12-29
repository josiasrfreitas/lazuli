// Joins what the parallel parts of the infrastructure tests reported, in the same places where a
// single run would have written it, and fails unless every test file of the repository ran once.
// Usage: node scripts/ci/merge-test-reports.mjs <directory with one subdirectory per part>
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

const TIERS = ["integration", "transport"];
const input = process.argv[2];
if (!input || !existsSync(input)) {
  process.stderr.write("Usage: node scripts/ci/merge-test-reports.mjs <directory of the parts>\n");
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
  for (const tier of TIERS) {
    const expected = listTestFiles(directory, tier).map((file) => file.split(path.sep).join("/"));
    if (expected.length === 0) continue;
    const files = checkFiles({ directory, tier, expected });
    const cases = mergeJunit(directory, tier);
    mergeCoverage(directory, tier);
    summary.push(
      `| ${directory} | ${tier} | ${files} de ${expected.length} | ${count(cases, /<testcase\b/gu)} | ${count(cases, /<skipped\b/gu)} | ${count(cases, /<failure\b/gu)} |`,
    );
  }

const text = `${[...summary, "", ...problems.map((problem) => `- ${problem}`)].join("\n")}\n`;
process.stdout.write(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
if (problems.length > 0) process.exitCode = 1;

/** The report of each part that has one. */
function read(...segments) {
  return parts
    .map((part) => path.join(part, ...segments))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8"));
}

function write(contents, ...segments) {
  const target = path.join(...segments);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function checkFiles({ directory, tier, expected }) {
  const records = read(directory, "reports", "files", `${tier}.jsonl`).join("");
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
  if (records) write(records, directory, "reports", "files", `${tier}.jsonl`);
  return new Set(ran).size;
}

function mergeJunit(directory, tier) {
  const reports = read(directory, "reports", "junit", `${tier}.xml`);
  const bodies = reports.map((report) => {
    const body = /<testsuites>\n?([\s\S]*)<\/testsuites>/u.exec(report)?.[1];
    if (body === undefined) problems.push(`${directory}: relatório JUnit de ${tier} incompleto.`);
    return body ?? "";
  });
  if (reports.length === 0) problems.push(`${directory}: nenhum relatório JUnit de ${tier}.`);
  const cases = bodies.join("");
  write(
    `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n${cases}</testsuites>\n`,
    directory,
    "reports",
    "junit",
    `${tier}.xml`,
  );
  return cases;
}

/** LCOV allows several records of one source file; its readers add their hits. */
function mergeCoverage(directory, tier) {
  const reports = read(directory, "coverage", tier, "lcov.info");
  if (reports.length === 0) problems.push(`${directory}: nenhuma cobertura de ${tier}.`);
  write(reports.join(""), directory, "coverage", tier, "lcov.info");
}

function count(contents, pattern) {
  return contents.match(pattern)?.length ?? 0;
}
