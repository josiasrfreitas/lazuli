// PID 1. Only Caddy listens on the Cloud Run interface. Stop accepting requests
// before shutting down Next, and exit the whole container if either process dies.
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

const next = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3000"],
  {
    cwd: "apps/web",
    stdio: "inherit",
    env: { ...process.env, PORT: "3000" },
  },
);
let proxy;
let stopping = false;
function shutdown(failed = false) {
  if (stopping) return;
  stopping = true;
  process.exitCode = failed ? 1 : 0;
  if (failed) console.error("Web process unavailable");
  if (proxy?.kill("SIGTERM")) proxy.once("close", () => next.kill("SIGTERM"));
  else next.kill("SIGTERM");
  setTimeout(() => {
    proxy?.kill("SIGKILL");
    next.kill("SIGKILL");
  }, 9000).unref();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => shutdown());
next.once("error", () => shutdown(true));
next.once("exit", () => shutdown(true));

function listening() {
  return new Promise((resolve) => {
    const socket = createConnection(3000, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

const deadline = Date.now() + 90_000;
while (!stopping && !(await listening())) {
  if (Date.now() > deadline) shutdown(true);
  await wait(100);
}
if (!stopping) {
  proxy = spawn("/usr/bin/caddy", ["run", "--config", "infra/deploy/gcp/Caddyfile"], {
    stdio: "inherit",
    env: { PORT: process.env.PORT || "8080", HOME: "/tmp", GOMAXPROCS: "1" },
  });
  proxy.once("error", () => shutdown(true));
  proxy.once("exit", () => shutdown(true));
}
