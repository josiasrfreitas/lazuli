import net from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
const sockets = new Set();
const relay = net.createServer((socket) => {
  sockets.add(socket);
  const pg = spawn("docker", ["exec", "-i", "lazuli-postgres", "nc", "127.0.0.1", "5432"], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  pg.on("error", () => socket.destroy());
  pg.stdin.on("error", () => socket.destroy());
  socket.on("error", () => socket.destroy());
  pg.on("exit", () => socket.destroy());
  socket.on("close", () => {
    sockets.delete(socket);
    pg.stdin.end();
    pg.kill();
  });
  socket.pipe(pg.stdin);
  pg.stdout.pipe(socket);
});
let step = "origem";
async function run(cmd, args) {
  const child = spawn(cmd, args, { stdio: "ignore" });
  const [code] = await once(child, "exit");
  if (code !== 0) throw Error();
  console.log(step + " OK");
}
try {
  const name = process.env.EVAL_NAME;
  const uri = new URL(process.env.DATABASE_URL);
  if (
    !/^chat_eval_[a-z0-9]{1,48}$/.test(name) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname) ||
    !["postgres:", "postgresql:"].includes(uri.protocol) ||
    ["staging", "prod"].includes(process.env.LAZULI_ENV)
  )
    throw Error();
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  uri.hostname = "127.0.0.1";
  uri.port = String(relay.address().port);
  uri.search = "";
  uri.hash = "";
  if (process.env.INIT === "1") {
    step = "criação";
    uri.pathname = "/postgres";
    const { default: pg } = await import("../../packages/db/node_modules/pg/lib/index.js");
    const client = new pg.Client({ connectionString: uri.href });
    await client.connect();
    try {
      const result = await client.query("select inet_server_addr() in ('127.0.0.1','::1') as ok");
      if (!result.rows[0].ok) throw Error();
      await client.query('CREATE DATABASE "' + name + '"');
    } finally {
      await client.end();
    }
  }
  uri.pathname = "/" + name;
  process.env.DATABASE_URL = uri.href;
  if (process.env.INIT === "1") {
    step = "migrações";
    await run("pnpm", ["--filter", "@lazuli/db", "prisma:deploy"]);
    step = "fixtures";
    await run("node", ["--import", "tsx", "bancada/avaliar/seed.ts"]);
  }
  step = "verificação SQL";
  await run("node", ["--import", "tsx", "bancada/avaliar/verify.ts"]);
} catch {
  console.error("Falha em " + step);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.destroy();
  if (relay.listening) relay.close();
}
