import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

// Cover fetch, HTTP and raw TCP, including Node commands spawned by the tests.
const preload = `--import=${import.meta.url}`;
if (!process.env.NODE_OPTIONS?.includes(preload)) {
  // Protect even tests that inherit a developer's state path and omit the fixture.
  // Child commands keep the per-test override installed by isolateProxy.
  const directory = mkdtempSync(path.join(tmpdir(), "lazuli-suite-proxy-"));
  process.env.LAZULI_PROXY_STATE_DIR = directory;
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, preload].filter(Boolean).join(" ");
}

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (Number(options?.port ?? options) === 2019) {
    // Proxy probes catch connection errors and treat them as an absent Caddy.
    process.exitCode = 1;
    throw new Error("Scripts tests must never connect to Caddy on port 2019");
  }
  return connect.apply(this, args);
};
