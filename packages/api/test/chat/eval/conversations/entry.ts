import { db } from "@lazuli/db";
import type { LanguageModel } from "ai";
import { readHistory } from "../../../../src/chat/history.js";
import { prismaChatStore } from "../../../../src/chat/store.js";
import { staff } from "../../../support/catalog-probes.js";
import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  MEMORY_SESSION_ID,
} from "../../../support/chat-test-support.js";
import { now } from "../fixture.js";
import type { Scenario } from "./truth.js";

export const modelId = "gpt-6-luna";
export type Message = { role: "USER" | "ASSISTANT"; text: string };
type Part = {
  type: string;
  id?: string;
  delta?: string;
  data?: {
    blocks?: unknown[];
    title?: string;
    result?: {
      rows?: unknown[];
      columns?: unknown[];
      analysis?: Record<string, unknown>;
      status: string;
    };
  };
};
// Adapter boundary. Retain UI blocks and their source cells for rendering,
// excluding tool arguments, plans, hidden reasoning and model-only metadata.
export function display(parts: Part[]) {
  const text = parts
    .filter((part) => part.type === "text-delta")
    .map((part) => part.delta)
    .join("");
  const blocks = parts.flatMap((part) =>
    part.type === "data-blocks" ? (part.data?.blocks ?? []) : [],
  );
  const results = parts.flatMap((part) => {
    const result = part.data?.result;
    if (part.type !== "data-catalog" || !result) return [];
    const { rows, columns, analysis, status } = result;
    return [
      {
        id: part.id,
        title: part.data?.title,
        status,
        columns,
        rows,
        ...(analysis
          ? { form: analysis["form"], coverage: analysis["coverage"], title: analysis["title"] }
          : {}),
      },
    ];
  });
  return { text, blocks, results };
}
export async function ask(
  role: Scenario["role"],
  question: string,
  history: Message[],
  model: LanguageModel,
) {
  const user = staff(role);
  const store = memoryChatStore({
    defaultModelId: modelId,
    offeredModelIds: [modelId],
    shareTraffic: false,
    allowedUserIds: [user.id],
  });
  const live = prismaChatStore(db);
  if (live.readTool) store.readTool = live.readTool;
  if (live.dataset) store.dataset = live.dataset;
  store.startTurn = async () => ({
    sessionId: MEMORY_SESSION_ID,
    messageId: "eval",
    history: await readHistory(
      {
        chatMessage: {
          findMany: ({ take }: { take: number }) =>
            Promise.resolve(history.slice().reverse().slice(0, take)),
        } as unknown as typeof db.chatMessage,
      },
      MEMORY_SESSION_ID,
    ),
  });
  const respond = memoryResponder({ createModel: () => model }, store);
  const response = await respond(
    { db, staffUser: user, now },
    chatRequest({ question, modelId, ...(history.length ? { sessionId: MEMORY_SESSION_ID } : {}) }),
  );
  if (!response.ok) throw new Error("Canal indisponível");
  const visible = display(await readUiChunks(response));
  const record = store.records.at(-1);
  return { visible, record };
}
