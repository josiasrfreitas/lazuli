import type { FailureDetails } from "../src/assistant/diagnostics.js";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

import { chatQuestionSchema } from "@lazuli/validators";
import { z } from "zod";
import type { History } from "../src/assistant/history.js";
import { createConversation, type Session } from "../src/assistant/session.js";
import { labReserve } from "../src/assistant/lab-budget.js";
import { requireLabWorkspace, requireLabFixture, runLabTurn } from "../src/assistant/lab-run.js";
import type { Usage } from "../src/assistant/meter.js";

const output = "/mnt/data/lazuli-365/motor/" + randomUUID() + ".jsonl";
const permissions = 0o600;
async function runQuestion(
  session: Session,
  { id, history, question }: { id: string; history: History; question: string },
): Promise<void> {
  const start = performance.now();
  const calls: object[] = [];
  const failures: FailureDetails[] = [];
  const steps: (Usage & { costUsd: number })[] = [];
  const reserve = labReserve();
  const answer = await runLabTurn(session, {
    id,
    question,
    history,
    signal: new AbortController().signal,
    events: () => Promise.resolve(),
    failure: (details) => {
      failures.push(details);
    },
    call: (tool, input) => {
      calls.push({ tool, input });
    },
    reserve: async (estimate) => {
      const settle = await reserve(estimate);
      return async (costUsd, usage) => {
        await settle(costUsd, usage);
        steps.push({ ...usage, costUsd });
      };
    },
  });
  const last = answer.length > 0 ? history.archive.at(-1) : undefined;
  const row = {
    question: last?.question,
    calls,
    failures,
    answer: last?.answer,
    ms: Math.round(performance.now() - start),
    steps,
    costUsd: steps.reduce((sum, step) => sum + step.costUsd, 0),
    ok: Boolean(last),
  };
  writeFileSync(output, JSON.stringify(row) + "\n", { flag: "a", mode: permissions });
  if (!last) throw new Error("Incomplete lab turn");
}
async function main(db: Session["db"]): Promise<void> {
  const file = process.argv[2];
  if (!file) throw new Error("Missing questions");
  const questions = z
    .array(chatQuestionSchema)
    .min(1)
    .parse(JSON.parse(readFileSync(file, "utf8")));
  const staffUser = await db.user.findUniqueOrThrow({ where: { email: "sistema@lazuli.local" } });
  const session = { db, staffUser };
  await requireLabFixture(session);
  const id = await createConversation(session);
  const history: History = { messages: [], archive: [] };
  process.stdout.write(output + "\n");
  for (const question of questions) await runQuestion(session, { id, history, question });
}
try {
  const db = await requireLabWorkspace();
  try {
    await main(db);
  } finally {
    await db.$disconnect();
  }
} catch {
  process.stderr.write(
    "Assistant lab failed. Check local fixture, private key, model and ledger.\n",
  );
  process.exitCode = 1;
}
