import type { AnswerEvent, ResultWindow } from "@lazuli/api";
import { ExpiredConversation, type AssistantEngine } from "./engine";

const gone = 410;

function post(
  url: string,
  { data, signal }: { data: object; signal: AbortSignal },
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
}
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<AnswerEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return;
      const lines = (buffer + decoder.decode(chunk.value, { stream: true })).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) yield JSON.parse(line) as AnswerEvent;
    }
  } finally {
    reader.releaseLock();
  }
}
export function httpEngine(url = "/api/laboratorio/assistente"): AssistantEngine {
  let current: { local: string; id: string } | undefined;
  return {
    async *answer({ conversation, turn, question }, signal) {
      const id = current?.local === conversation ? current.id : undefined;
      const response = await post(url, {
        data: { type: "answer", turn, question, conversation: id },
        signal,
      });
      const assigned = response.headers.get("x-conversation");
      if (!response.ok || !assigned || !response.body) {
        yield { type: "failed", reason: "failed" };
        return;
      }
      if (signal.aborted) return;
      for await (const event of events(response.body)) {
        if (event.type === "done" || event.type === "part")
          current = { local: conversation, id: assigned };
        yield event;
      }
    },
    async read(request, signal) {
      if (current?.local !== request.conversation) throw new Error("Conversation unavailable");
      const response = await post(url, {
        data: { ...request, type: "read", conversation: current.id },
        signal,
      });
      if (response.status === gone) throw new ExpiredConversation();
      if (!response.ok) throw new Error("Result unavailable");
      return response.json() as Promise<ResultWindow>;
    },
  };
}
