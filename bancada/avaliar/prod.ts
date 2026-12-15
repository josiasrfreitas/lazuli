import { createChatLanguageModel } from "../../packages/integrations/src/chat-model.js";
import { chatCostUsd, chatModelPrice } from "../../packages/api/src/chat/models.js";
import { db } from "./db.js";
import { now } from "../../packages/api/test/chat/eval/fixture.js";
import { readHistory } from "../../packages/api/src/chat/history.js";
import { prismaChatStore } from "../../packages/api/src/chat/store.js";
import { staff } from "../../packages/api/test/support/catalog-probes.js";
import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  MEMORY_SESSION_ID,
} from "../../packages/api/test/support/chat-test-support.js";
import type { Dialog } from "./light.js";
import { reserve } from "../chat/cost.js";
import type { Turn } from "../chat/contract.js";
const modelId = "gpt-6-luna";
export function visible(parts: any[]) {
  const lines = parts
    .filter((p) => p.type === "text-delta")
    .map((p) => p.delta)
    .join("");
  const blocks = parts.flatMap((p) => (p.type === "data-blocks" ? p.data.blocks : []));
  const results = parts.filter((p) => p.type === "data-catalog" && p.data?.result);
  const output = [lines];
  for (const {
    data: { result: r },
  } of results) {
    if (r.status !== "ok") {
      output.push(r.message ?? "Consulta indisponível");
      continue;
    }
    if (blocks.length && !r.analysis && r.item !== "recebiveis") continue;
    const columns = (r.columns ?? []).filter(
      (c) => !c.name.endsWith("_id") && !c.label.startsWith("Identificador de"),
    );
    output.push(
      [
        r.analysis?.title,
        columns.map((c) => c.label).join(" | "),
        ...(r.rows ?? []).map((row) => columns.map((c) => row[c.name]).join(" | ")),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  for (const block of blocks) {
    if (block.type === "text") {
      output.push(block.text);
      continue;
    }
    const rows = results.find((p) => p.id === block.result)?.data.result.rows ?? [];
    if (block.where?.length || block.comparison || block.sortBy)
      throw Error("Bloco exige revisão visual");
    if (block.type === "stat") {
      const values = rows.map((row) => row[block.column]);
      if (!["sum", "first", "count"].includes(block.aggregate))
        throw Error("Agregação não suportada");
      output.push(
        block.label +
          " " +
          (block.aggregate === "count"
            ? values.length
            : block.aggregate === "first"
              ? values[0]
              : values.reduce((a, b) => a + b, 0)),
      );
    } else {
      const names = block.columns ?? [block.x, ...block.series.map((s) => s.column)];
      output.push(
        [
          block.title,
          names.join(" | "),
          ...rows
            .slice(0, block.limit ?? rows.length)
            .map((row) => names.map((name) => row[name]).join(" | ")),
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }
  }
  return output.filter(Boolean).join("\n");
}
export async function production(dialog: Dialog) {
  const user = staff((dialog.role ?? "ADMIN") as any);
  const store = memoryChatStore({
    defaultModelId: modelId,
    offeredModelIds: [modelId],
    shareTraffic: false,
    allowedUserIds: [user.id],
  });
  const live = prismaChatStore(db);
  store.readTool = live.readTool;
  store.dataset = live.dataset;
  const history: { role: string; text: string }[] = [];
  store.startTurn = async () => ({
    sessionId: MEMORY_SESSION_ID,
    messageId: "eval",
    history: await readHistory(
      {
        chatMessage: {
          findMany: ({ take }) => Promise.resolve([...history].reverse().slice(0, take)),
        } as any,
      },
      MEMORY_SESSION_ID,
    ),
  });
  const turns: Turn[] = [];
  for (const { q: question } of dialog.turns) {
    const start = Date.now();
    const charge = reserve("avaliar-prod", 0.01);
    const createModel = () => createChatLanguageModel(modelId, { shareTraffic: false });
    const respond = memoryResponder({ createModel }, store);
    const before = store.records.length;
    const response = await respond(
      { db, staffUser: user, now },
      chatRequest({
        question,
        modelId,
        ...(history.length ? { sessionId: MEMORY_SESSION_ID } : {}),
      }),
    );
    const parts = await readUiChunks(response);
    const record = store.records[before];
    const finished = response.ok && record?.status === "finished";
    const cost =
      finished && !record.unknownSteps ? chatCostUsd(record, chatModelPrice(modelId)!) : 0.01;
    charge(cost);
    history.push({ role: "USER", text: question }, { role: "ASSISTANT", text: record?.text ?? "" });
    turns.push({
      question,
      answer: finished ? visible(parts) : "",
      ms: Date.now() - start,
      cost,
      calls: (record?.toolCalls ?? []).map((c) => ({ tool: c.toolName, input: null, ms: 0 })),
    });
  }
  return turns;
}
