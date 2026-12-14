import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import "./support/guard-caddy.mjs";

it("blocks the default Caddy admin port even when a command catches fetch errors", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    try {
      await fetch("http://caddy.invalid:2019/config/");
    } catch (error) {
      console.error(error.cause?.message);
    }
  `,
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must never connect to Caddy on port 2019/);
});
