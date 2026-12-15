import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { db } from "@lazuli/db";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { chatCostUsd, chatModelPrice } from "../../../../src/chat/models.js";
import { stepEstimate } from "../../../../src/chat/budget.js";
import { spending } from "../spending.js";
import { verifyOrigin } from "../fixture.js";
import { ask, modelId, type Message, type display } from "./entry.js";
import { scenarios, truths } from "./truth.js";
export type Tape = {
  key: string;
  fingerprint: string;
  cost: number;
  ms: number;
  assistant: string;
  visible: ReturnType<typeof display>;
  finished: boolean;
};
const maxUsd = 0.3;
export function load(file: string): Tape[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Tape);
}
export async function runConversations(args: string[]): Promise<void> {
  const [mode, tier = "", file, sealed] = args;
  const items = scenarios(tier, sealed);
  const oracle = await truths(items);
  const count = items.flatMap((item) => item.turns).length;
  if (mode === "verify") {
    process.stdout.write(
      JSON.stringify({ conversations: items.length, turns: count, truths: oracle.size }) + "\n",
    );
    return;
  }
  if (!file || mode !== "live" || !file.startsWith("/"))
    throw new Error("Arquivo privado obrigatório");
  const price = chatModelPrice(modelId)!;
  const reserve = stepEstimate(price);
  const fingerprint = createHash("sha256").update(JSON.stringify({ items, modelId })).digest("hex");
  if (!existsSync(file)) writeFileSync(file, "", { flag: "wx", mode: 0o600 });
  const attempts = load(file);
  const tape = attempts.filter((row) => row.finished);
  const previous = attempts.reduce((sum, row) => sum + row.cost, 0);
  if (!Number.isFinite(previous) || previous < 0 || previous >= maxUsd)
    throw new Error("Limite atingido");
  const cap = Math.min(Number(args[4] ?? maxUsd), maxUsd - previous);
  const budget = spending({ cap, reserve });
  const dispatch = budget.guard(globalThis.fetch);
  const createModel = () =>
    createChatLanguageModel(modelId, {
      shareTraffic: false,
      fetch: async (input, init) => {
        await verifyOrigin(db);
        const response = await dispatch(input, init);
        const remaining = response.headers.get("x-ratelimit-remaining-requests");
        if (!response.ok) {
          const parsed = (await response
            .clone()
            .json()
            .catch(() => null)) as { error?: { code?: string } } | null;
          const code = parsed?.error?.code;
          process.stderr.write(
            JSON.stringify({
              status: response.status,
              code: code && /^[a-z_]{1,48}$/u.test(code) ? code : "unknown",
              remaining: Number(remaining),
            }) + "\n",
          );
        } else if (remaining !== null)
          process.stderr.write(
            JSON.stringify({ status: response.status, remaining: Number(remaining) }) + "\n",
          );
        return response;
      },
    });

  let index = 0;
  outer: for (const item of items) {
    const history: Message[] = [];
    for (const [position, turn] of item.turns.entries()) {
      const key = item.id + "." + (position + 1);
      let row = tape[index];
      if (row && (row.key !== key || row.fingerprint !== fingerprint))
        throw new Error("Gravação incompatível");
      if (!row) {
        if (budget.total() + reserve > cap) break outer;
        const model = createModel();
        if (!model) throw new Error("Modelo indisponível");
        const start = Date.now();
        const { visible, record } = await ask(item.role, turn.question, history, model);
        const finished = record?.status === "finished";
        const cost = budget.settle(
          record && finished && !record.unknownSteps ? chatCostUsd(record, price) : null,
          record?.modelRequests ?? 0,
        );
        row = {
          key,
          fingerprint,
          cost,
          ms: Date.now() - start,
          assistant: record?.text ?? "",
          visible,
          finished,
        };
        appendFileSync(file, JSON.stringify(row) + "\n");
        tape.push(row);
        if (!finished) break outer;
      }
      history.push(
        { role: "USER", text: turn.question },
        { role: "ASSISTANT", text: row.assistant },
      );
      index++;
    }
  }
  process.stdout.write(
    JSON.stringify({
      turns: index,
      planned: count,
      usd: previous + budget.total(),
      ms: load(file).reduce((sum, row) => sum + row.ms, 0),
    }) + "\n",
  );
}
