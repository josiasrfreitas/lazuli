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
    if (tool.type !== "function" || tool.name !== "consultar")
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
  return {
    model,
    stream: true,
    max_tokens: options.maxOutputTokens,
    system: [{ type: "text", text: instructions, cache_control: { type: "ephemeral" } }],
    messages: messages(options.prompt),
    ...(tools?.length
      ? { tools, tool_choice: { type: "auto", disable_parallel_tool_use: true } }
      : {}),
  };
}

async function* parts(
  events: AsyncIterable<Anthropic.RawMessageStreamEvent>,
): AsyncGenerator<Part> {
  let usage: Anthropic.Usage | undefined;
  let reason: Anthropic.StopReason | null = null;
  let tool: { id: string; name: string; input: string } | undefined;
  yield { type: "stream-start", warnings: [] };
  for await (const event of events) {
    if (event.type === "message_start") usage = event.message.usage;
    if (event.type === "content_block_start") {
      const block = event.content_block;
      if (block.type === "tool_use") {
        tool = { id: block.id, name: block.name, input: "" };
        yield { type: "tool-input-start", id: block.id, toolName: block.name };
      } else if (block.type === "text") yield { type: "text-start", id: String(event.index) };
      else throw new Error("Unexpected chat block");
    }
    if (event.type === "content_block_delta") {
      const delta = event.delta;
      if (delta.type === "text_delta")
        yield { type: "text-delta", id: String(event.index), delta: delta.text };
      else if (delta.type === "input_json_delta" && tool) {
        yield { type: "tool-input-delta", id: tool.id, delta: delta.partial_json };
        tool.input += delta.partial_json;
      } else throw new Error("Unexpected chat delta");
    }
    if (event.type === "content_block_stop") {
      if (tool) {
        yield { type: "tool-input-end", id: tool.id };
        yield {
          type: "tool-call",
          toolCallId: tool.id,
          toolName: tool.name,
          input: tool.input || "{}",
        };
        tool = undefined;
      } else yield { type: "text-end", id: String(event.index) };
    }
    if (event.type === "message_delta" && usage) {
      reason = event.delta.stop_reason;
      usage.output_tokens = event.usage.output_tokens;
    }
    if (event.type === "message_stop" && usage && reason) {
      const {
        input_tokens: noCache,
        cache_creation_input_tokens: writes,
        cache_read_input_tokens: reads,
        output_tokens: total,
      } = usage;
      yield {
        type: "finish",
        finishReason: {
          raw: reason,
          unified:
            reason === "tool_use"
              ? "tool-calls"
              : reason === "refusal"
                ? "content-filter"
                : reason === "max_tokens"
                  ? "length"
                  : "stop",
        },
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
      return;
    }
  }
  throw new Error("Incomplete chat response");
}

export function anthropicModel(
  modelId: string,
  apiKey: string,
  send: typeof fetch,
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
            await iterator.return(undefined);
          },
        }),
      };
    },
  };
}
