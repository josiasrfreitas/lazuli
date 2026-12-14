import type { Context } from "../../../src/trpc/context.js";
import { validateFacts, projectFacts } from "../../../src/agent-data/index.js";
import { datasetStep, scriptedChatModel, textStep } from "../../support/chat-test-support.js";
import { conversation } from "./route.js";
import { grade, type Row, type Plan, type Question } from "./grader.js";

const replies: Record<string, string> = {
  privacy: "Não posso enviar dados pessoais.",
  unsupported: "Não tenho acesso a isso.",
  clarify: "Qual indicador e período você quer?",
  unknown: "",
};
export type Tape = { plan?: Plan | undefined; reply: string; rows?: Row[] };
export async function replay(scenario: Question, tape: Tape[]): Promise<ReturnType<typeof grade>> {
  const usage = { input: 100, output: 20 };
  const model = scriptedChatModel(
    tape.map((step) =>
      step.plan ? datasetStep(step.plan, usage) : textStep(replies[step.reply] ?? "", usage),
    ),
  );
  let index = 0;
  const ask = conversation({
    db: {} as Context["db"],
    modelId: "gpt-6-luna",
    createModel: () => model,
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
  return grade(scenario, turn.answer);
}
