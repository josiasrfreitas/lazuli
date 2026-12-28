import { VerificationUnavailable } from "./verification-unavailable.js";
import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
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
const maxTables = 10;
const maxRows = 30_000;
export const maxSql = 10_000;
const startupDeadline = 2000;
const deadline = 1500;

const maxColumns = 256;
const denied =
  /^(?:sqlite_.*|pragma.*|attach|detach|vacuum|load_extension|readfile|writefile|fts|dbstat|recursive|insert|update|delete|drop|alter|create|replace|reindex|analyze|transaction|begin|commit|rollback|savepoint|release|end_transaction|randomblob|zeroblob|printf|format|json.*|eval|shell)$/iu;
function allowed(sql: string, catalog: Table[]): boolean {
  if (sql.length > maxSql || !/^\s*(?:select|with)\b/iu.test(sql)) return false;
  if (sql.includes("--") || sql.includes("/*")) return false;
  sql = sql.replaceAll(/"[a-zA-Z_][a-zA-Z0-9_.]*"/gu, (token) => token.slice(1, -1));
  const tokens =
    sql.match(/'(?:''|[^'])*'|[a-zA-Z_][a-zA-Z_0-9]*|\d+(?:\.\d+)?|\|\||<>|>=|<=|!=|\s+|./gu) ?? [];
  return validTokens(tokens, catalog);
}
function validTokens(tokens: string[], catalog: Table[]): boolean {
  let referencesResult = false;

  for (const token of tokens) {
    if (/^\s+$/u.test(token)) continue;
    if (/^'(?:''|[^'])*'$/u.test(token) || /^\d/u.test(token)) continue;
    if (token === "||" || /^(?:[()+*/=<>.,%-]|<>|>=|<=|!=)$/u.test(token)) continue;
    const word = token.toLowerCase();
    if (!/^[a-z_][a-z_0-9]*$/u.test(word) || denied.test(word)) return false;
    if (catalog.some((table) => table.name === word)) referencesResult = true;
  }
  return referencesResult;
}

export class Workspace {
  constructor(
    private readonly inputs: Table[],
    private readonly signal?: AbortSignal,
  ) {}

  async verify(sql: string): Promise<Outcome> {
    const result = await this.query(sql);
    if (result.status === "load" || result.status === "timeout")
      throw new VerificationUnavailable();
    return result;
  }
  async query(sql: string): Promise<Outcome> {
    this.signal?.throwIfAborted();
    if (!allowed(sql, this.inputs)) return { status: "denied" };
    if (!withinLimits(this.inputs)) return { status: "limit" };
    return slots.run(this.signal, () => execute({ sql, tables: this.inputs }, this.signal));
  }
}

function execute(
  message: { sql: string; tables: Table[] },
  signal?: AbortSignal,
): Promise<Outcome> {
  const deployed = "/app/packages/api/src/assistant/calculation/sqlite.mjs";
  const script = existsSync(deployed) ? deployed : path.join(import.meta.dirname, "sqlite.mjs");
  const child = fork(script, [], {
    // Next augments ProcessEnv with NODE_ENV. The child deliberately inherits nothing.
    env: Object.create(null) as NodeJS.ProcessEnv,
    execArgv: ["--max-old-space-size=64", "--no-warnings"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  return new Promise((resolve, reject) => {
    let outcome: Outcome | undefined;
    const finish = (reply: Outcome): void => {
      if (outcome) return;
      outcome = reply;
      child.kill("SIGKILL");
    };
    const failure = (): void => finish({ status: "load" });
    let timer = setTimeout(failure, startupDeadline);
    signal?.addEventListener("abort", failure, { once: true });
    child.once("message", (ready: string) => {
      if (ready !== "ready" || outcome) return failure();
      clearTimeout(timer);
      timer = setTimeout(() => finish({ status: "timeout" }), deadline);
      child.once("message", finish);
      try {
        child.send(message, (error) => {
          if (error) failure();
        });
      } catch {
        failure();
      }
    });
    child.on("error", failure);
    // Keep the permit until the child and its IPC channel have closed.
    child.once("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", failure);
      if (signal?.aborted)
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException("Cancelled", "AbortError"),
        );
      else resolve(outcome ?? { status: "load" });
    });
  });
}
export function withinLimits(inputs: Table[]): boolean {
  return (
    inputs.length > 0 &&
    inputs.length <= maxTables &&
    inputs.every((table) => table.columns.length <= maxColumns && table.rows.length <= maxRows) &&
    Buffer.byteLength(JSON.stringify(inputs)) <= maxBytes
  );
}
