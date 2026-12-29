import {
  createOfflineAssistantModel,
  type ChatLanguageModel,
} from "@lazuli/integrations/chat-model";
import type { AnswerPart } from "./answer.js";

// A local Responses transport. Only the tool calls are scripted. IDs, counts,
// table rows and chart values come from the authenticated conversation.
type Item = { type: string; output?: string };
type Summary = { id: string; nome: string; total: number };
function summaries(body: string): Summary[] {
  const { input } = JSON.parse(body) as { input: Item[] };
  return input
    .slice(input.findLastIndex((item) => "role" in item && item.role === "user"))
    .filter((item) => item.type === "function_call_output" && item.output)
    .map((item) => {
      const summary = JSON.parse(item.output!) as Summary;
      if (!summary.id) throw new Error("Missing tool result");
      return summary;
    });
}
function call(name: string, args: object): object[] {
  const id = crypto.randomUUID();
  const item = {
    type: "function_call",
    status: "completed",
    id,
    name,
    call_id: id,
    arguments: JSON.stringify(args),
  };
  return [
    { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
    {
      type: "response.function_call_arguments.delta",
      item_id: id,
      output_index: 0,
      delta: item.arguments,
    },
    { type: "response.output_item.done", output_index: 0, item },
  ];
}
function respond(results: Summary[]): object[] {
  const sources = ["lista_turmas", "lista_alunos", "lista_parcelas"];
  const next = sources.at(results.length);
  if (next) return call("consultar", { nome: next });
  const [classes, students, installments, calculation] = results;
  if (!classes || !students || !installments) throw new Error("Missing reads");
  if (!calculation)
    return call("calcular", {
      ids: [classes.id],
      motor: "steps",
      steps: JSON.stringify([{ op: "group", by: ["semestre"], metrics: { turmas: "count" } }]),
    });
  const result = calculation.id;
  const parts: AnswerPart[] = [
    {
      type: "text",
      text: `Na base de teste há ${classes.total} turmas, ${students.total} alunos e ${installments.total} parcelas. A distribuição das turmas inclui todos os semestres.`,
    },
    {
      type: "chart",
      width: "full",
      style: null,
      form: "bar",
      extra: [],
      split: null,
      result,
      title: "Turmas por semestre",
      ["x"]: "semestre",
      ["y"]: "turmas",
    },
    {
      type: "table",
      width: "full",
      style: null,
      result,
      title: "Total de turmas por semestre",
      columns: ["semestre", "turmas"],
    },
  ];
  return [
    { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "msg" } },
    {
      type: "response.output_text.delta",
      item_id: "msg",
      output_index: 0,
      delta: JSON.stringify({ parts }),
    },
  ];
}
function localResponse(body: string): Response {
  const events = respond(summaries(body));
  events.push({
    type: "response.completed",
    response: {
      id: crypto.randomUUID(),
      status: "completed",
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  });
  return new Response(events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

export function labModel(): ChatLanguageModel {
  return createOfflineAssistantModel("gpt-6.1-terra", {
    shareTraffic: false,
    fetch: (_url, init) => {
      if (typeof init?.body !== "string") throw new Error("Expected serialized request");
      return Promise.resolve(localResponse(init.body));
    },
  });
}
