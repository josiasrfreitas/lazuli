import {
  createOfflineAssistantModel,
  type ChatLanguageModel,
} from "@lazuli/integrations/chat-model";

import type { Level } from "./lab-levels.js";
import { examples } from "./layers-examples.js";

/*
 * A model that always reads the receipts, makes one mistake, groups them by month and draws them. It answers nothing;
 * it walks the loop, the tools, the checks and the files without a key and without a cost.
 */
type Item = { type?: string; role?: string; output?: string };

function callOf(name: string, args: object): object[] {
  const id = crypto.randomUUID();
  const item = { type: "function_call", status: "completed", id, name, call_id: id };
  const text = JSON.stringify(args);
  return [
    { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
    {
      type: "response.function_call_arguments.delta",
      item_id: id,
      output_index: 0,
      delta: text,
    },
    { type: "response.output_item.done", output_index: 0, item: { ...item, arguments: text } },
  ];
}
function textOf(parts: object[]): object[] {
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
function drawn(result: string, level: Level): object {
  const example = examples.find(({ id }) => id === "barras-e-linha");
  if (level !== "N0" && example)
    return JSON.parse(
      JSON.stringify(example.chart).replaceAll('"r1"', JSON.stringify(result)),
    ) as object;
  return {
    type: "chart",
    result,
    title: "Receita por mês",
    ["x"]: "mes",
    ["y"]: "recebido_reais",
    form: "bar",
    extra: [],
    split: null,
    width: "full",
    style: null,
  };
}
function respond(body: string, level: Level): object[] {
  const { input } = JSON.parse(body) as { input: Item[] };
  const turn = input.slice(input.findLastIndex(({ role }) => role === "user"));
  const outputs = turn
    .filter(({ type, output }) => type === "function_call_output" && output)
    .map(({ output }) => JSON.parse(output ?? "{}") as { id?: string; erro?: string });
  const [receipts, months] = outputs.flatMap(({ id }) => id ?? []);
  if (!receipts)
    return callOf("consultar", {
      nome: "lista_recebimentos",
      filtros: { de: "2026-07-01", ate: "2026-12-31" },
    });
  // A wrong column on purpose, so a failed calculation walks the path too.
  if (!outputs.some(({ erro }) => erro))
    return callOf("calcular", {
      ids: [receipts],
      motor: "sql",
      sql: `SELECT SUM(lucro_reais) AS lucro_reais FROM ${receipts}`,
    });
  if (!months)
    return callOf("calcular", {
      ids: [receipts],
      motor: "sql",
      sql: `SELECT mes, SUM(valor_reais) AS recebido_reais, SUM(liquido_apos_estornos_reais) AS liquido_reais FROM ${receipts} GROUP BY mes ORDER BY mes`,
    });
  return textOf([{ type: "text", text: "Ensaio sem modelo." }, drawn(months, level)]);
}

export function rehearsalModel(level: Level): ChatLanguageModel {
  return createOfflineAssistantModel("gpt-6-luna", {
    shareTraffic: false,
    fetch: (_url, init) => {
      if (typeof init?.body !== "string") throw new Error("Expected serialized request");
      const events = respond(init.body, level);
      events.push({
        type: "response.completed",
        response: {
          id: crypto.randomUUID(),
          status: "completed",
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      });
      const body = events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("");
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "text/event-stream" } }),
      );
    },
  });
}
