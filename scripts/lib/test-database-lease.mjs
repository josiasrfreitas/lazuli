// Preloaded in every test process of the infrastructure tiers when CI prepares one database per
// process (LAZULI_TEST_DATABASES). Test files clean up after themselves but share tables, so two
// may only run at the same time on different databases. The process holds its database until exit.
import { appendFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import { isMainThread } from "node:worker_threads";

const { LAZULI_TEST_DATABASES, LAZULI_TEST_LEASES, LAZULI_TEST_RECORD } = process.env;

// The runner itself also loads this file, and so do the worker threads started by a test.
if (LAZULI_TEST_LEASES && process.env.NODE_TEST_CONTEXT && isMainThread) {
  const slot = lease(Number(LAZULI_TEST_DATABASES));
  const url = new URL(process.env.DATABASE_URL);
  url.pathname += `_${slot}`;
  process.env.DATABASE_URL = url.href;
  process.on("exit", () => {
    const file = path.relative(process.cwd(), process.argv[1]).split(path.sep).join("/");
    const seconds = Math.round(process.uptime());
    appendFileSync(LAZULI_TEST_RECORD, `${JSON.stringify({ file, seconds, database: slot })}\n`);
    unlinkSync(leasePath(slot));
  });
}

function leasePath(slot) {
  return path.join(LAZULI_TEST_LEASES, String(slot));
}

function lease(count) {
  for (let slot = 1; slot <= count; slot++) {
    try {
      writeFileSync(leasePath(slot), String(process.pid), { flag: "wx" });
      return slot;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  // Never share: a test process killed by the system keeps its database, and the run has failed.
  throw new Error(`All ${count} test databases are taken; an earlier test process was killed.`);
}
