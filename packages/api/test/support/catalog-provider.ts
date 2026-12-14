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

export function anthropicStream(
  text: string,
  stop: string | { reason: string; usage: Record<string, number | null> },
): Response {
  const { reason, usage } =
    typeof stop === "string" ? { reason: stop, usage: { output_tokens: 20 } } : stop;
  const tool = reason === "tool_use";
  const events = [
    {
      type: "message_start",
      message: {
        usage: {
          input_tokens: 100,
          cache_creation_input_tokens: 50,
          cache_read_input_tokens: 30,
          output_tokens: 1,
        },
      },
    },
    { type: "content_block_start", index: 1, content_block: { type: "thinking", thinking: "" } },
    {
      type: "content_block_delta",
      index: 1,
      delta: { type: "signature_delta", signature: "private-fixture-signature" },
    },
    { type: "content_block_stop", index: 1 },
    {
      type: "content_block_start",
      index: 0,
      content_block: tool
        ? { type: "tool_use", name: "consultar", id: "tool_1", input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: tool ? { type: "input_json_delta", partial_json: text } : { type: "text_delta", text },
    },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: reason }, usage },
    { type: "message_stop" },
  ];
  return new Response(
    events
      .map((event) => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n")
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
