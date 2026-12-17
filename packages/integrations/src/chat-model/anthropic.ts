import Anthropic from "@anthropic-ai/sdk";
import type { ChatLanguageModel } from "../chat-model.js";

type Options = Parameters<ChatLanguageModel["doStream"]>[0];
type Result = Awaited<ReturnType<ChatLanguageModel["doStream"]>>;
type Part = Result["stream"] extends ReadableStream<infer P> ? P : never;

function messages(prompt: Options["prompt"]): Anthropic.MessageParam[] {
  return prompt.map(({ role, content }): Anthropic.MessageParam => {
    if (role === "system") throw new Error("Unexpected chat system message");
    const blocks = content.map((part): Anthropic.ContentBlockParam => {
      if (part.type === "text") return { type: "text", text: part.text };
      if (part.type === "tool-call")
        return { type: "tool_use", name: part.toolName, id: part.toolCallId, input: part.input };
      if (part.type === "tool-result" && "value" in part.output)
        return {
          type: "tool_result",
          tool_use_id: part.toolCallId,
          content: JSON.stringify(part.output.value),
        };
      throw new Error("Unsupported chat content");
    });
    return { role: role === "assistant" ? "assistant" : "user", content: blocks };
  });
}

function request(model: string, options: Options): Anthropic.MessageCreateParamsStreaming {
  const instructions = options.providerOptions?.["anthropic"]?.["instructions"];
  if (typeof instructions !== "string" || !options.maxOutputTokens)
    throw new Error("Missing chat instructions");
  const tools = options.tools?.map((tool): Anthropic.Tool => {
    if (tool.type !== "function" || (tool.name !== "consultar" && tool.name !== "compor"))
      throw new Error("Unexpected chat tool");
    return {
      name: tool.name,
      description: tool.description ?? "",
      input_schema: {
        ...tool.inputSchema,
        type: "object",
        required: tool.inputSchema.required ?? [],
      },
    };
  });
  const toolChoice: Anthropic.ToolChoice = options.prompt.some((message) => message.role === "tool")
    ? { type: "none" }
    : { type: "auto", disable_parallel_tool_use: true };
  return {
    model,
    stream: true,
    output_config: { effort: "low" },
    thinking: { type: "adaptive", display: "omitted" },
    max_tokens: options.maxOutputTokens,
    system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
    messages: messages(options.prompt),
    ...(tools?.length ? { tools, tool_choice: toolChoice } : {}),
  };
}

type Event = Anthropic.RawMessageStreamEvent;
type Tool = { id: string; name: string; input: string };

class Content {
  private tool: Tool | undefined;

  start(event: Extract<Event, { type: "content_block_start" }>): Part {
    const block = event.content_block;
    if (block.type === "text") return { type: "text-start", id: String(event.index) };
    if (block.type !== "tool_use") throw new Error("Unexpected chat block");
    this.tool = { id: block.id, name: block.name, input: "" };
    return { type: "tool-input-start", id: block.id, toolName: block.name };
  }

  delta(event: Extract<Event, { type: "content_block_delta" }>): Part {
    const { delta } = event;
    if (delta.type === "text_delta")
      return { type: "text-delta", id: String(event.index), delta: delta.text };
    if (delta.type !== "input_json_delta" || !this.tool) throw new Error("Unexpected chat delta");
    this.tool.input += delta.partial_json;
    return { type: "tool-input-delta", id: this.tool.id, delta: delta.partial_json };
  }

  stop(index: number): Part[] {
    const tool = this.tool;
    if (!tool) return [{ type: "text-end", id: String(index) }];
    this.tool = undefined;
    return [
      { type: "tool-input-end", id: tool.id },
      { type: "tool-call", toolCallId: tool.id, toolName: tool.name, input: tool.input || "{}" },
    ];
  }
}

type Finish = Extract<Part, { type: "finish" }>;
function stopReason(reason: Anthropic.StopReason): Finish["finishReason"]["unified"] {
  if (reason === "tool_use") return "tool-calls";
  if (reason === "refusal") return "content-filter";
  if (reason === "max_tokens") return "length";
  return "stop";
}

function finish(usage: Anthropic.Usage | undefined, reason: Anthropic.StopReason | null): Finish {
  if (!usage || !reason) throw new Error("Incomplete chat response");
  const {
    input_tokens: noCache,
    cache_creation_input_tokens: writes,
    cache_read_input_tokens: reads,
    output_tokens: total,
  } = usage;
  return {
    type: "finish",
    finishReason: { raw: reason, unified: stopReason(reason) },
    usage: {
      inputTokens: {
        total: noCache + (writes ?? 0) + (reads ?? 0),
        noCache,
        cacheRead: reads ?? undefined,
        cacheWrite: writes ?? undefined,
      },
      outputTokens: { total, text: undefined, reasoning: undefined },
    },
  };
}

// Claude 5.5 may emit private reasoning blocks even with display omitted.
// Discard the whole block, including its signature, before building chat history.
async function* visibleEvents(events: AsyncIterable<Event>): AsyncGenerator<Event, void> {
  let hidden: number | undefined;
  for await (const event of events) {
    if (
      event.type === "content_block_start" &&
      (event.content_block.type === "thinking" || event.content_block.type === "redacted_thinking")
    )
      hidden = event.index;
    if ("index" in event && event.index === hidden) {
      if (event.type === "content_block_stop") hidden = undefined;
      continue;
    }
    yield event;
  }
}

// Message deltas contain cumulative values, not incremental token counts.
function updateUsage(
  usage: Anthropic.Usage,
  delta: Extract<Event, { type: "message_delta" }>["usage"],
): void {
  for (const field of [
    "input_tokens",
    "output_tokens",
    "cache_read_input_tokens",
    "cache_creation_input_tokens",
  ] as const) {
    const count = delta[field];
    if (count !== null && count !== undefined) usage[field] = count;
  }
}

async function* parts(events: AsyncIterable<Event>): AsyncGenerator<Part, void> {
  let usage: Anthropic.Usage | undefined;
  let reason: Anthropic.StopReason | null = null;
  const content = new Content();
  yield { type: "stream-start", warnings: [] };
  for await (const event of visibleEvents(events)) {
    if (event.type === "message_start") usage = event.message.usage;
    if (event.type === "content_block_start") yield content.start(event);
    if (event.type === "content_block_delta") yield content.delta(event);
    if (event.type === "content_block_stop") yield* content.stop(event.index);
    if (event.type === "message_delta" && usage) {
      reason = event.delta.stop_reason;
      updateUsage(usage, event.usage);
    }
    if (event.type === "message_stop") {
      yield finish(usage, reason);
      return;
    }
  }
  throw new Error("Incomplete chat response");
}

export function anthropicModel(
  modelId: string,
  { apiKey, send }: { apiKey: string; send: typeof fetch },
): ChatLanguageModel {
  const client = new Anthropic({
    apiKey,
    fetch: send,
    maxRetries: 0,
    baseURL: "https://api.anthropic.com",
    logLevel: "off",
  });
  return {
    specificationVersion: "v4",
    provider: "anthropic",
    modelId,
    supportedUrls: {},
    doGenerate() {
      throw new Error("Streaming only");
    },
    async doStream(options) {
      const events = await client.messages.create(request(modelId, options), {
        signal: options.abortSignal,
      });
      const iterator = parts(events);
      return {
        stream: new ReadableStream<Part>({
          async pull(controller) {
            const next = await iterator.next();
            if (next.done) controller.close();
            else controller.enqueue(next.value);
          },
          async cancel() {
            await iterator.return();
          },
        }),
      };
    },
  };
}
