import { appendFileSync } from "node:fs";
import type { Turn } from "./contract.js";

// Provider and database exceptions may embed the request, SQL or returned values.
const messages = new Set([
  "Referência não traduzida na resposta.",
  "The operation was aborted due to timeout",
  "This operation was aborted",
  "fetch failed",
  "terminated",
  "provider",
  "Resposta interrompida.",
  "Resposta vazia.",
]);
export function diagnostic(
  error: unknown,
  turn: Turn,
  number: number,
  phase: string,
  activeMs?: number,
) {
  const e = error instanceof Error ? error : undefined;
  const status = (e as { statusCode?: unknown } | undefined)?.statusCode;
  const frames = e?.stack?.split("\n").flatMap((line) => {
    const frame = /^\s+at .*?([\w.-]+\.[cm]?[jt]s):([0-9]+):([0-9]+)\)?$/.exec(line);
    return frame ? [frame.slice(1).join(":")] : [];
  });
  return {
    at: new Date().toISOString(),
    pid: process.pid,
    turn: number,
    phase,
    error:
      e && /^(?:Error|TypeError|RangeError|TimeoutError|AbortError|AI_\w+Error)$/.test(e.name)
        ? e.name
        : "Error",
    message: e && messages.has(e.message) ? e.message : "Mensagem externa omitida por privacidade",
    status: typeof status === "number" ? status : undefined,
    stack: frames ?? [],
    ms: turn.ms,
    steps: turn.timings ?? [],
    activeMs,
    tools: turn.calls.map(({ step, tool, ms }) => ({ step, tool, ms })),
  };
}
export function failTurn(
  error: unknown,
  turn: Turn,
  number: number,
  phase: string,
  activeMs?: number,
) {
  turn.executionFailed = true;
  turn.answer = "Não consegui concluir desta vez. Pode tentar de novo?";
  try {
    appendFileSync(
      "/mnt/data/lazuli-365/chat-falhas.jsonl",
      JSON.stringify(diagnostic(error, turn, number, phase, activeMs)) + "\n",
      { mode: 0o600 },
    );
  } catch {
    console.error("Não foi possível registrar a falha do turno", number);
  }
}
