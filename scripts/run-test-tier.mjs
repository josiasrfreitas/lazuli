import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { URL } from "node:url";

import { listTestFiles, takeShard } from "./lib/test-files.mjs";

const tier = process.argv[2];
const validTiers = new Set(["unit", "integration", "transport"]);
if (!validTiers.has(tier)) {
  process.stderr.write("Usage: node scripts/run-test-tier.mjs <unit|integration|transport>\n");
  process.exit(2);
}

const packageDirectory = process.cwd();
const infrastructure = tier === "integration" || tier === "transport";
const allTestFiles = listTestFiles(packageDirectory, tier);
const testFiles = takeShard(allTestFiles, process.env.LAZULI_TEST_SHARD);

if (testFiles.length === 0) {
  process.stdout.write(`No ${tier} tests to run in ${packageDirectory}.\n`);
  process.exit(0);
}

const needsTypeScriptLoader = testFiles.some(
  (file) => file.endsWith(".ts") || file.endsWith(".tsx"),
);
const setupPath = path.join(packageDirectory, "test", "setup.mjs");
const databases = infrastructure ? readDatabases() : 0;
const recorded = Boolean(process.env.LAZULI_TEST_SHARD);
const commonArguments = [
  ...(infrastructure ? ["--env-file-if-exists=../../.env"] : []),
  ...(needsTypeScriptLoader ? ["--import", "tsx"] : []),
  ...(recorded ? ["--import", new URL("lib/test-file-record.mjs", import.meta.url).href] : []),
  // Chooses the database before the setup of the package connects to it.
  ...(databases > 0
    ? ["--import", new URL("lib/test-database-lease.mjs", import.meta.url).href]
    : []),
  ...(existsSync(setupPath) ? ["--import", setupPath] : []),
  "--test",
  ...(infrastructure ? [`--test-concurrency=${databases || 1}`] : []),
];
const reportArguments =
  process.env.CI === "true" ? ciReportArguments(tier) : ["--test-reporter=spec"];

const leases = databases > 0 ? mkdtempSync(path.join(tmpdir(), "lazuli-test-leases-")) : undefined;
const result = spawnSync(process.execPath, [...commonArguments, ...reportArguments, ...testFiles], {
  env: {
    ...process.env,
    NODE_ENV: "test",
    ...(leases ? { LAZULI_TEST_LEASES: leases } : {}),
    ...(recorded ? { LAZULI_TEST_RECORD: createRecord() } : {}),
    // Unit imports may initialize database clients, but must never reach a real database.
    ...(infrastructure ? {} : { DATABASE_URL: "postgresql://unit:unit@127.0.0.1:1/lazuli_unit" }),
  },
  stdio: "inherit",
});
if (leases) rmSync(leases, { recursive: true, force: true });
if (result.error) throw result.error;
process.exit(result.status ?? 1);

/** How many copies of the database exist, named after it with _1, _2...; without them, one file at a time. */
function readDatabases() {
  const value = process.env.LAZULI_TEST_DATABASES;
  if (!value) return 0;
  if (!/^[1-9]\d?$/u.test(value))
    throw new Error("LAZULI_TEST_DATABASES must be an integer from 1 to 99.");
  return Number(value);
}

/** Which files really ran; the CI job that joins the shards checks it against the repository. */
function createRecord() {
  const directory = path.join(packageDirectory, "reports", "files");
  mkdirSync(directory, { recursive: true });
  const record = path.join(directory, `${tier}.jsonl`);
  rmSync(record, { force: true });
  return record;
}

function ciReportArguments(testTier) {
  const junitDirectory = path.join(packageDirectory, "reports", "junit");
  const coverageDirectory = path.join(packageDirectory, "coverage", testTier);
  mkdirSync(junitDirectory, { recursive: true });
  mkdirSync(coverageDirectory, { recursive: true });
  return [
    "--experimental-test-coverage",
    "--test-coverage-include=src/**",
    "--test-reporter=spec",
    "--test-reporter-destination=stdout",
    "--test-reporter=junit",
    `--test-reporter-destination=${path.join(junitDirectory, `${testTier}.xml`)}`,
    "--test-reporter=lcov",
    `--test-reporter-destination=${path.join(coverageDirectory, "lcov.info")}`,
  ];
}
