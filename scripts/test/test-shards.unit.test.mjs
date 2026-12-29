import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

import { takeShard } from "../lib/test-files.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGE = "packages/core";

async function repository(context) {
  const directory = await mkdtemp(path.join(tmpdir(), "lazuli-shards-"));
  context.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}
async function write(directory, file, contents) {
  const target = path.join(directory, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
}
/** Writes down when it had which database, long enough to overlap with the files beside it. */
const testFile = (name, { fails = false } = {}) => `
  import assert from "node:assert/strict";
  import { appendFileSync } from "node:fs";
  import { it } from "node:test";
  import { setTimeout } from "node:timers/promises";
  import "../src/core.mjs";
  it("${name}", async () => {
    const database = new URL(process.env.DATABASE_URL).pathname;
    const from = Date.now();
    await setTimeout(150);
    appendFileSync("uses.jsonl", JSON.stringify({ database, from, to: Date.now() }) + "\\n");
    assert.equal(${fails}, false);
  });`;
function runTier(directory, shard) {
  const env = {
    ...process.env,
    CI: "true",
    DATABASE_URL: "postgresql://lazuli@127.0.0.1:1/lazuli?schema=public",
    LAZULI_TEST_DATABASES: "2",
    ...(shard ? { LAZULI_TEST_SHARD: shard } : {}),
  };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(
    process.execPath,
    [path.join(root, "scripts/run-test-tier.mjs"), "integration"],
    { cwd: path.join(directory, PACKAGE), env, encoding: "utf8" },
  );
}
function merge(directory) {
  return spawnSync(
    process.execPath,
    [path.join(root, "scripts/ci/merge-test-reports.mjs"), "parts", "integration"],
    { cwd: directory, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } },
  );
}
async function runParts(directory, parts) {
  for (const part of parts) {
    const result = runTier(directory, `${part}/2`);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    for (const folder of ["reports", "coverage"]) {
      const source = path.join(directory, PACKAGE, folder);
      await cp(source, path.join(directory, "parts", String(part), PACKAGE, folder), {
        recursive: true,
      });
      await rm(source, { recursive: true });
    }
  }
}
async function writeTests(directory, names) {
  await write(directory, `${PACKAGE}/src/core.mjs`, "export const core = 1;\n");
  for (const name of names)
    await write(directory, `${PACKAGE}/test/${name}.integration.test.mjs`, testFile(name));
}

it("gives every file to exactly one shard and refuses a shard that does not exist", () => {
  const files = ["a", "b", "c", "d", "e"];
  assert.deepEqual(takeShard(files, "1/2"), ["a", "c", "e"]);
  assert.deepEqual(takeShard(files, "2/2"), ["b", "d"]);
  assert.deepEqual(takeShard(files, ""), files);
  for (const shard of ["0/2", "3/2", "2", "a/b"])
    assert.throws(() => takeShard(files, shard), /Invalid test shard/u);
});

it("runs files at the same time, never two of them on one database", async (context) => {
  const directory = await repository(context);
  await writeTests(directory, ["a", "b", "c", "d", "e", "f"]);
  const result = runTier(directory, "1/1");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const lines = await readFile(path.join(directory, PACKAGE, "uses.jsonl"), "utf8");
  const uses = lines
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(uses.length, 6);
  assert.deepEqual([...new Set(uses.map(({ database }) => database))].toSorted(), [
    "/lazuli_1",
    "/lazuli_2",
  ]);
  const overlaps = uses.flatMap((left, index) =>
    uses.slice(index + 1).filter((right) => left.from < right.to && right.from < left.to),
  );
  assert.ok(overlaps.length > 0, "nothing ran at the same time");
  for (const database of ["/lazuli_1", "/lazuli_2"]) {
    const own = uses
      .filter((use) => use.database === database)
      .toSorted((left, right) => left.from - right.from);
    for (const [index, use] of own.slice(1).entries()) assert.ok(own[index].to <= use.from);
  }
});

it("still fails the run when a file fails on a database of its own", async (context) => {
  const directory = await repository(context);
  await writeTests(directory, ["a"]);
  await write(directory, `${PACKAGE}/test/b.integration.test.mjs`, testFile("b", { fails: true }));
  assert.equal(runTier(directory).status, 1);
});

it("joins the reports of the parts where a single run would have written them", async (context) => {
  const directory = await repository(context);
  await writeTests(directory, ["a", "b", "c"]);
  await runParts(directory, [1, 2]);
  const result = merge(directory);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /\| packages\/core \| integration \| 3 de 3 \| 3 \| 0 \| 0 \|/u);
  const report = (file) => readFile(path.join(directory, PACKAGE, file), "utf8");
  const junit = await report("reports/junit/integration.xml");
  assert.deepEqual(
    [...junit.matchAll(/<testcase name="(\w)"/gu)].map(([, name]) => name).toSorted(),
    ["a", "b", "c"],
  );
  assert.equal(junit.match(/<testsuites>/gu).length, 1);
  const coverage = await report("coverage/integration/lcov.info");
  assert.equal(coverage.match(/SF:src\/core\.mjs/gu).length, 2);
});

it("fails when a part is missing, naming the files that nobody ran", async (context) => {
  const directory = await repository(context);
  await writeTests(directory, ["a", "b", "c"]);
  await runParts(directory, [1]);
  const result = merge(directory);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /packages\/core\/test\/b\.integration\.test\.mjs rodou 0 vezes/u);
});

it("fails when only one of the parts lost a report, or left it cut short", async (context) => {
  const directory = await repository(context);
  await writeTests(directory, ["a", "b", "c"]);
  await runParts(directory, [1, 2]);
  const junit = path.join(directory, "parts/1", PACKAGE, "reports/junit/integration.xml");
  await rm(junit);
  const coverage = path.join(directory, "parts/2", PACKAGE, "coverage/integration/lcov.info");
  const contents = await readFile(coverage, "utf8");
  await writeFile(coverage, contents.slice(0, contents.lastIndexOf("end_of_record")));
  const result = merge(directory);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /packages\/core, integration, 1: relatório JUnit incompleto/u);
  assert.match(result.stdout, /packages\/core, integration, 2: cobertura incompleta/u);
});
