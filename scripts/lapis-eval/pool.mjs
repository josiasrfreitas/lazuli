import { setTimeout as delay } from "node:timers/promises";

const transport = new Set([
  "57P01",
  "57P02",
  "57P03",
  "P1001",
  "P1002",
  "P1017",
  "P2024",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);
export function transient(error) {
  for (let e = error; e; e = e.cause) {
    if (
      e.infrastructure === true ||
      transport.has(e.code) ||
      transport.has(e.originalCode) ||
      transport.has(e.meta?.driverAdapterError?.cause?.originalCode)
    )
      return true;
    if (/57P01|connection terminated|server closed the connection/i.test(e.message ?? ""))
      return true;
  }
  return false;
}
export function interrupted({ events, failures }) {
  return (
    events.some((e) => ["connection", "busy"].includes(e.reason)) ||
    failures.some((f) => transient(f) || [408, 429, 500, 502, 503, 504].includes(f.status))
  );
}

// Each worker owns one whole conversation, including retries. Only accepted attempts
// enter the positional output. The journal retains partial and superseded attempts.
export async function pool(dialogs, width, run, log, stopped, waitSeconds = 0) {
  const results = Array(dialogs.length);
  let next = 0,
    fatal;
  async function worker() {
    while (!fatal && !stopped() && next < dialogs.length) {
      const slot = next++;
      const dialog = dialogs[slot];
      for (let attempt = 1; attempt <= 3 && !stopped() && !fatal; attempt++) {
        const rows = [];
        const report = { dialog: dialog.id, attempt, costUsd: 0 };
        try {
          await run(dialog, rows, report);
          if (stopped()) report.status = "cap";
          else if (rows.length !== dialog.turns.length) throw Error("Incomplete conversation");
          else {
            results[slot] = rows;
            report.status = "complete";
          }
        } catch (error) {
          if (stopped()) report.status = "cap";
          else if (transient(error)) {
            report.status = "infrastructure";
            report.code = error.code ?? error.name;
            report.retryAfter = error.retryAfter ?? attempt;
          } else {
            report.status = "fatal";
            fatal = error;
          }
        } finally {
          log({ ...report, rows });
        }
        if (report.status !== "infrastructure" || attempt === 3) break;
        await delay(1000 * Math.max(report.retryAfter, waitSeconds * attempt));
      }
    }
  }
  await Promise.all(Array.from({ length: width }, worker));
  if (fatal) throw fatal;
  return results;
}
