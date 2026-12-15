import type { TransactionClient } from "@lazuli/db";
import { auditSchema, judgment, rubricVersion, replySchema, type Decision } from "./refusal.js";
import type { Context } from "../../../src/trpc/context.js";
import { validateFacts, projectFacts } from "../../../src/agent-data/index.js";
import { datasetStep, scriptedChatModel, textStep } from "../../support/chat-test-support.js";
import { conversation } from "./route.js";
import {
  grade,
  gradeEvidence,
  type Evidence,
  type Grade,
  type Row,
  type Plan,
  type Question,
} from "./grader.js";

export type Synthetic = {
  plan?: Plan | undefined;
  reply: "answer" | "unknown" | Decision;
  rows?: Row[];
};
export async function simulate(
  scenario: Question,
  tape: Synthetic[],
): Promise<ReturnType<typeof grade>> {
  const usage = { input: 100, output: 20 };
  const model = scriptedChatModel(
    tape.flatMap((step) =>
      step.plan
        ? [datasetStep(step.plan, usage), textStep("{{abertura:dados}}.", usage)]
        : textStep(
            typeof step.reply === "object"
              ? JSON.stringify({ blocks: [{ type: "text", text: "Resposta de teste." }] })
              : "",
            usage,
          ),
    ),
  );
  let index = 0;
  const ask = conversation({
    db: {} as Context["db"],
    modelId: "gpt-6-luna",
    createModel: () => model,
    // Offline turns use the same school calendar as the December fixture.
    readTool: (read) =>
      Promise.resolve(
        read({
          period: {
            findFirst: ({
              where,
            }: {
              where: {
                name?: string;
                startDate?: { lte: Date };
                endDate?: { lt?: Date; gte?: Date };
              };
            }) =>
              Promise.resolve(
                [
                  {
                    name: "2027.1",
                    startDate: new Date("2027-02-09"),
                    endDate: new Date("2027-07-26"),
                  },
                  {
                    name: "2026.2",
                    startDate: new Date("2026-08-24"),
                    endDate: new Date("2027-02-08"),
                  },
                ].find(
                  (row) =>
                    (!where.name || row.name === where.name) &&
                    (!where.startDate || row.startDate <= where.startDate.lte) &&
                    (!where.endDate?.lt || row.endDate < where.endDate.lt) &&
                    (!where.endDate?.gte || row.endDate >= where.endDate.gte),
                ) ?? null,
              ),
          },
        } as object as TransactionClient),
      ),
    dataset: (scope, input) =>
      Promise.resolve(
        projectFacts(
          validateFacts({ staffUser: scope.staffUser, client: "chat" }, input)!,
          tape.at(index)?.rows ?? scenario.rows,
        ),
      ),
  });
  if (scenario.first) {
    await ask(scenario.first);
    index++;
  }
  const turn = await ask(scenario.text);
  const signal = tape.at(-1)?.reply;
  if (typeof signal === "object")
    turn.answer.judge = {
      version: rubricVersion,
      costUsd: 0,
      verdict: { score: 2, decision: signal },
    };
  // The original synthetic corpus tests the data and visual only.
  if (signal === "answer" && turn.answer.text.startsWith("Aqui estão os dados."))
    turn.answer.text = "";
  return grade(scenario, turn.answer);
}

// Live evidence already passed through the route and normalization. Never fill gaps from the oracle.
export type Tape = Partial<Omit<Evidence, "rows">> & { version?: number; rows?: Row[] | undefined };
export const version = 3;
function complete(turn: Tape): turn is Evidence & { version: number } {
  return (
    !!turn &&
    turn.version === version &&
    Array.isArray(turn.rows) &&
    typeof turn.form === "string" &&
    auditSchema.safeParse(turn.audit).success &&
    judgment.optional().safeParse(turn.judge).success &&
    replySchema.safeParse(turn.reply).success &&
    typeof turn.failed === "boolean" &&
    typeof turn.rejected === "boolean" &&
    typeof turn.truncated === "boolean"
  );
}
function failed(cause: string): Grade {
  return { grade: "failed", request: null, result: null, presentation: null, causes: [cause] };
}
export function replay(scenario: Question, tape: Tape[]): Grade {
  if (!Array.isArray(tape) || tape.length !== (scenario.first ? 2 : 1))
    return failed("incomplete recording");
  if (!tape.every((turn) => complete(turn))) return failed("invalid recording");
  const last = tape.at(-1)!;
  if (tape.slice(0, -1).some((turn) => turn.failed || turn.rejected || turn.truncated))
    return failed("invalid prior turn");
  return gradeEvidence(scenario, last);
}
