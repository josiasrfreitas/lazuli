import { spawn } from "node:child_process";
import { once } from "node:events";
import { board } from "./board.js";
import { fixture, shutdown } from "../chat/fixture.js";
import { spent, SpendingLimit } from "../chat/cost.js";
import { light, type Dialog } from "./light.js";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import type { Turn } from "../chat/contract.js";
const args = process.argv.slice(2);
const arg = (key: string) => args.find((a) => a.startsWith("--" + key + "="))?.split("=")[1];
const engine = arg("engine") ?? "steps";
const dir = "/mnt/data/lazuli-365/rodadas";
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!["prod", "sql", "steps", "ladder"].includes(engine)) throw Error("Use prod, sql ou steps");
export async function pool<T, R>(rows: T[], fn: (item: T) => Promise<R>, limit = 12) {
  let cursor = 0;
  const results: R[] = [];
  await Promise.all(
    Array.from({ length: Math.min(limit, rows.length) }, async () => {
      while (cursor < rows.length) {
        const i = cursor++;
        results[i] = await fn(rows[i]!);
      }
    }),
  );
  return results;
}
// Replays use no Luna traffic. Serialize only the Codex judge across processes.
async function grading<T>(fn: () => Promise<T>) {
  const lock = spawn(
    "flock",
    ["-x", "/tmp/lazuli-juiz-codex.lock", "sh", "-c", "echo ready && cat >/dev/null"],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  try {
    await Promise.race([
      once(lock.stdout, "data"),
      once(lock, "exit").then(() => {
        throw Error("Sem trava do juiz");
      }),
    ]);
    return await fn();
  } finally {
    lock.stdin.end();
  }
}
async function run() {
  await fixture();
  const { oracle } = await import("./db.js");
  const { production } = await import("./prod.js");
  const { assess, report } = await import("./score.js");
  const start = Date.now();
  for (const stage of ["relampago", "rapida", "completa", "assistente", "estresse", "regressao"]) {
    if (!arg("etapa") && ["assistente", "estresse", "regressao"].includes(stage)) continue;
    if (arg("etapa") && arg("etapa") !== stage) continue;
    const selection = arg("ids")?.split(",");
    if (
      selection &&
      (!arg("etapa") ||
        arg("id") ||
        arg("tema") ||
        !selection.every((id) => /^[A-Z]+[0-9]+$/.test(id)))
    )
      throw Error("Use --ids com uma etapa e sem outros filtros de seleção");
    const version =
      engine +
      (arg("sem") ? "-sem-" + arg("sem") : "") +
      (selection ? "-" + selection.join("-") : "");
    const path = dir + "/" + version + "-" + stage;
    const prev = existsSync(path + ".json") ? JSON.parse(readFileSync(path + ".json", "utf8")) : {};
    const all: Dialog[] =
      stage === "relampago"
        ? light
        : ["assistente", "estresse", "regressao"].includes(stage)
          ? JSON.parse(readFileSync(new URL("./" + stage + ".json", import.meta.url), "utf8"))
          : (await import("./dev.js")).dev;
    let items =
      stage === "completa"
        ? all.concat(JSON.parse(readFileSync(new URL("./ampla.json", import.meta.url), "utf8")))
        : all;
    if (
      ["completa", "estresse"].includes(stage) &&
      process.env.EVAL_NAME !== "chat_eval_completa365"
    )
      throw Error("Use a base ampliada");
    if (selection) {
      items = items.filter((item) => selection.includes(item.id));
      if (items.length !== selection.length) throw Error("Identificador ausente ou duplicado");
    }
    if (arg("id")) items = items.filter((i) => i.id === arg("id"));
    if (arg("tema")) items = items.filter((i) => i.turns.some((t) => t.subject === arg("tema")));
    if (args.includes("--falhas"))
      items = items.filter((i) => prev[i.id]?.some((t) => t.kind !== "certa"));
    if (!items.length) {
      console.log(stage, "sem conversas selecionadas");
      continue;
    }
    const truths = await oracle(items);
    if (args.includes("--sql")) {
      console.log(stage, items.length, items.flatMap((i) => i.turns).length);
      continue;
    }
    const recorded = arg("reler") ? JSON.parse(readFileSync(arg("reler")!, "utf8")) : null;
    const chat = engine === "prod" || recorded ? null : await import("../chat/index.js");
    const from = Date.now();
    const data = await pool(items, async (item) => {
      let turns: Turn[] = [];
      try {
        turns = recorded
          ? recorded[item.id]
          : chat
            ? await chat.conversar(
                item.turns.map((t) => t.q),
                { role: item.role ?? "ADMIN", engine, sem: arg("sem") },
              )
            : await production(item);
      } catch (err) {
        if (err instanceof SpendingLimit) throw err;
        console.error(item.id, "erro de execução", err instanceof Error ? err.name : "");
      }
      return [item.id, turns] as const;
    });
    const tape = Object.fromEntries(data);
    const file = path + "-" + from + ".json";
    if (!recorded) writeFileSync(file, JSON.stringify(tape), { mode: 0o600 });
    const scores = await grading(async () =>
      Object.fromEntries(
        await pool(
          items,
          async (item) => [item.id, await assess(item, truths.get(item.id)!, tape[item.id] ?? [])],
          6,
        ),
      ),
    );
    if (!recorded || args.includes("--piloto"))
      writeFileSync(
        (arg("reler")?.startsWith(dir + "/")
          ? arg("reler")!.replace(/\.json$/, "") + ".astra"
          : path + "-" + from + ".astra") + ".notas.json",
        JSON.stringify(scores),
        { mode: 0o600 },
      );
    const complete = Object.values(scores).every((rows) =>
      rows.every((row) => row.kind !== "execução"),
    );
    const publish =
      complete && !args.includes("--piloto") && (!recorded || args.includes("--registrar"));
    const pass = report(stage, scores, prev);
    board(tape, scores, prev, version, stage, arg("mudanca") ?? "Referência", publish);
    if (publish)
      writeFileSync(path + ".json", JSON.stringify({ ...prev, ...scores }), { mode: 0o600 });
    console.log(((Date.now() - from) / 1000).toFixed(1) + "s", recorded ? "releitura" : file);
    if (!pass) {
      process.exitCode = 1;
      break;
    }
    if (arg("id") || arg("tema") || args.includes("--falhas")) break;
  }
  console.log(
    "Tempo",
    ((Date.now() - start) / 1000).toFixed(1) + "s",
    "US$ bancada",
    spent().total.toFixed(5),
  );
}
try {
  const repeat = arg("repetir") === "3" ? 3 : 1;
  for (let i = 0; i < repeat; i++) await run();
} catch (e) {
  console.error(
    "Falha na avaliação",
    e instanceof Error ? e.name : "",
    e instanceof Error
      ? e.stack
          ?.split("\n")
          .filter((l) => l.includes("/bancada/"))
          .slice(0, 2)
      : "",
  );
  process.exitCode = 2;
} finally {
  await shutdown();
}
