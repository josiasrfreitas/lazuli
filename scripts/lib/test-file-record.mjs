// Preloaded in every test process when the run must tell which files it executed.
import { appendFileSync } from "node:fs";
import path from "node:path";
import { isMainThread } from "node:worker_threads";

const { LAZULI_TEST_RECORD } = process.env;

// The runner itself also loads this file, and so do the worker threads started by a test.
if (LAZULI_TEST_RECORD && process.env.NODE_TEST_CONTEXT && isMainThread) {
  process.on("exit", () => {
    const file = path.relative(process.cwd(), process.argv[1]).split(path.sep).join("/");
    const seconds = Math.round(process.uptime());
    appendFileSync(LAZULI_TEST_RECORD, `${JSON.stringify({ file, seconds })}\n`);
  });
}
