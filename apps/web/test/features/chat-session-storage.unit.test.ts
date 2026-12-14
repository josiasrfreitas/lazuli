import assert from "node:assert/strict";
import { it } from "node:test";
import { readSession, writeSession } from "../../src/features/chat-elements/session-store.js";

void it("restores text and a chart placeholder without saving tool results in the tab", () => {
  let raw = "";
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      setItem: (_key: string, value: string) => {
        raw = value;
      },
      getItem: () => raw,
    },
  });
  try {
    writeSession("person", {
      viewAs: "dev",
      messages: [
        { id: "q", role: "user", parts: [{ type: "text", text: "Pergunta" }] },
        {
          id: "a",
          role: "assistant",
          metadata: { sessionId: "session" },
          parts: [
            {
              type: "data-catalog",
              id: "call",
              data: {
                title: "private",
                result: {
                  status: "ok",
                  item: "private",
                  period: { kind: "none" },
                  columns: [],
                  rows: [{ studentName: "private" }],
                  model: {
                    item: "private",
                    period: { kind: "none" },
                    rowCount: 1,
                    truncated: false,
                    columns: [],
                  },
                },
              },
            },
            {
              type: "data-blocks",
              data: { blocks: [{ type: "table", result: "call", columns: ["studentName"] }] },
            },
            { type: "text", text: "Resposta" },
          ],
        },
      ],
    });
    assert.doesNotMatch(raw, /private|rows|output|studentName|months/u);
    const stored = readSession("person");
    assert.equal(stored?.messages[1]?.metadata?.sessionId, "session");
    assert.deepEqual(stored?.messages[1]?.parts, [
      { type: "data-chart-placeholder", data: true },
      { type: "text", text: "Resposta" },
    ]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
