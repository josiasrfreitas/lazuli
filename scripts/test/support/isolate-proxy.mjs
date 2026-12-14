import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { URL } from "node:url";
import "./guard-caddy.mjs";

export async function isolateProxy(context) {
  const directory = await mkdtemp(path.join(tmpdir(), "lazuli-test-proxy-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  // The command tests use spawnSync, so the admin API needs its own event loop.
  const child = fork(new URL("fake-caddy.mjs", import.meta.url), [], { execArgv: [] });
  const exited = once(child, "exit");
  context.after(async () => {
    if (child.connected) child.disconnect();
    await exited;
  });
  const [{ adminPort, httpPort }] = await Promise.race([
    once(child, "message"),
    exited.then(() => {
      throw new Error("Fake Caddy exited before startup");
    }),
  ]);
  for (const [name, value] of Object.entries({
    LAZULI_PROXY_STATE_DIR: directory,
    LAZULI_CADDY_ADMIN_PORT: String(adminPort),
    LAZULI_CADDY_HTTP_PORT: String(httpPort),
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    context.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}
