import net from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { verifyOrigin, now } from "../../packages/api/test/chat/eval/fixture.js";
export { now };
export const today = "2026-12-14";
let connection: ReturnType<typeof connect> | undefined;

async function connect() {
  const uri = new URL(process.env.DATABASE_URL!);
  const name = process.env.EVAL_NAME ?? "chat_eval_conversa";
  if (
    !/^chat_eval_[a-z0-9]{1,48}$/.test(name) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname) ||
    !["postgres:", "postgresql:"].includes(uri.protocol) ||
    ["staging", "prod"].includes(process.env.LAZULI_ENV ?? "")
  )
    throw Error("Base não permitida");
  const sockets = new Set<net.Socket>();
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
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  uri.hostname = "127.0.0.1";
  uri.port = String((relay.address() as net.AddressInfo).port);
  uri.search = "";
  uri.hash = "";
  uri.pathname = "/" + name;
  process.env.DATABASE_URL = uri.href;
  const close = () => {
    for (const socket of sockets) socket.destroy();
    relay.close();
  };
  try {
    const { db } = await import("../../packages/db/src/index.js");
    try {
      await verifyOrigin(db);
    } catch {
      await db.$disconnect();
      throw Error("Fixture não verificada");
    }
    return { db, close };
  } catch {
    close();
    throw Error("Fixture não verificada");
  }
}
export async function fixture() {
  connection ??= connect();
  return (await connection).db;
}
export async function shutdown() {
  if (!connection) return;
  const { db, close } = await connection;
  try {
    await db.$disconnect();
  } finally {
    close();
    connection = undefined;
  }
}
