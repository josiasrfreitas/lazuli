import type { AnswerEvent, ResultWindow } from "@lazuli/api";
import { ExpiredConversation, type AssistantEngine } from "./engine";

const gone = 410,
  serverError = 500;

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
/** Refused before anything ran. */
function refused({ ok, status }: Response): boolean {
  return !ok && status < serverError;
}
/** A proxy in trouble says nothing about the answer behind it: that one is lost, not failed. */
function opened({ ok, headers, body }: Response): {
  assigned: string;
  body: ReadableStream<Uint8Array>;
} {
  const assigned = headers.get("x-conversation");
  if (!ok || !assigned || !body) throw new Error("Answer lost");
  return { assigned, body };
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
export function httpEngine(url: string): AssistantEngine {
  let current: { local: string; id: string } | undefined;
  return {
    async *answer({ conversation, turn, question, release, model }, signal) {
      const id = current?.local === conversation ? current.id : undefined;
      const response = await post(url, {
        data: { type: "answer", turn, question, release, model, conversation: id },
        signal,
      });
      if (refused(response)) {
        yield { type: "failed", reason: "failed" };
        return;
      }
      const { assigned, body } = opened(response);
      if (signal.aborted) return;
      for await (const event of events(body)) {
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
