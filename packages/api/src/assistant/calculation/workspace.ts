import { fork } from "node:child_process";
import { join } from "node:path";
import type { Result as Source, Row } from "../result.js";
import { Slots } from "./slots.js";

const slots = new Slots();
type Table = Pick<Source, "name" | "columns" | "rows">;
export type Result = { status: "ok"; columns: string[]; rows: Row[]; truncated: boolean };
export type Outcome =
  | Result
  | {
      status: "invalid" | "columns" | "denied" | "limit" | "timeout" | "load" | "partial";
      hint?: string;
    };
const maxBytes = 12_000_000;
const maxRows = 30000;
const maxSql = 10000;
const deadline = 1500;

const maxColumns = 256;
const denied =
  /^(?:sqlite_.*|pragma.*|attach|detach|vacuum|load_extension|readfile|writefile|fts|dbstat|recursive|insert|update|delete|drop|alter|create|replace|reindex|analyze|transaction|begin|commit|rollback|savepoint|release|end_transaction|randomblob|zeroblob|printf|format|json.*|eval|shell)$/iu;
function allowed(sql: string, catalog: Table[]): boolean {
  if (sql.length > maxSql || !/^\s*(?:select|with)\b/iu.test(sql)) return false;
  sql = sql.replace(/"[a-zA-Z_][a-zA-Z0-9_.]*"/gu, (token) => token.slice(1, -1));
  const tokens =
    sql.match(/'(?:''|[^'])*'|[a-zA-Z_][a-zA-Z_0-9]*|\d+(?:\.\d+)?|<>|>=|<=|!=|\s+|./gu) ?? [];
  let referencesResult = false;
  if (sql.includes("--") || sql.includes("/*")) return false;
  for (const token of tokens) {
    if (/^\s+$/u.test(token)) continue;
    if (/^'(?:''|[^'])*'$/u.test(token) || /^\d/u.test(token)) continue;
    if (/^(?:[()+*/=<>.,%-]|<>|>=|<=|!=)$/u.test(token)) continue;
    const word = token.toLowerCase();
    if (!/^[a-z_][a-z_0-9]*$/u.test(word) || denied.test(word)) return false;
    if (catalog.some((t) => t.name === word)) referencesResult = true;
  }
  return referencesResult;
}

export class Workspace {
  constructor(
    private readonly inputs: Table[],
    private readonly signal?: AbortSignal,
  ) {}

  async query(sql: string): Promise<Outcome> {
    this.signal?.throwIfAborted();
    if (!allowed(sql, this.inputs)) return { status: "denied" };
    if (!withinLimits(this.inputs)) return { status: "limit" };
    return slots.run(this.signal, () => execute(sql, this.inputs, this.signal));
  }
}

function execute(sql: string, tables: Table[], signal?: AbortSignal): Promise<Outcome> {
  const path = process.env.LAZULI_SQLITE_CHILD ?? join(import.meta.dirname, "sqlite.mjs");
  const child = fork(path, [], {
    env: {},
    execArgv: ["--max-old-space-size=64", "--no-warnings"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  return new Promise((resolve, reject) => {
    let outcome: Outcome | undefined;
    const finish = (reply: Outcome) => {
      if (outcome) return;
      outcome = reply;
      child.kill("SIGKILL");
    };
    const failure = () => finish({ status: "load" });
    const timer = setTimeout(() => finish({ status: "timeout" }), deadline);
    signal?.addEventListener("abort", failure, { once: true });
    child.once("message", finish);
    child.on("error", failure);
    // Keep the permit until the child and its IPC channel have closed.
    child.once("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", failure);
      if (signal?.aborted) reject(signal.reason);
      else resolve(outcome ?? { status: "load" });
    });
    try {
      child.send({ sql, tables }, (error) => {
        if (error) failure();
      });
    } catch {
      failure();
    }
  });
}
export function withinLimits(inputs: Table[]): boolean {
  return (
    inputs.length > 0 &&
    inputs.length <= 10 &&
    inputs.every((t) => t.columns.length <= maxColumns && t.rows.length <= maxRows) &&
    Buffer.byteLength(JSON.stringify(inputs)) <= maxBytes
  );
}
