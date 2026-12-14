export function serializedBody(body: NonNullable<Parameters<typeof fetch>[1]>["body"]): string {
  if (typeof body !== "string") throw new Error("Expected a serialized request");
  return body;
}

export function catalogStream(
  first: boolean,
  {
    key = "receita_anual",
    answer,
    input = {},
  }: { key?: string; answer?: string; input?: object } = {},
): Response {
  const item = {
    type: "function_call",
    status: "completed",
    id: "fc_1",
    name: "consultar",
    call_id: "call_ledger",
    arguments: JSON.stringify({ pedido: { key, input } }),
  };
  const text =
    answer ??
    JSON.stringify({
      blocks: [{ type: "table", result: "call_ledger", columns: ["ano", "recebido"] }],
    });
  const events: object[] = first
    ? [
        { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
        {
          type: "response.function_call_arguments.delta",
          item_id: item.id,
          output_index: 0,
          delta: item.arguments,
        },
        { type: "response.output_item.done", output_index: 0, item },
      ]
    : [
        {
          type: "response.output_item.added",
          output_index: 0,
          item: { type: "message", id: "msg" },
        },
        { type: "response.output_text.delta", output_index: 0, item_id: "msg", delta: text },
      ];
  events.push({
    type: "response.completed",
    response: {
      id: "resp_1",
      status: "completed",
      usage: { input_tokens: 100, output_tokens: 30 },
    },
  });
  return new Response(events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}
