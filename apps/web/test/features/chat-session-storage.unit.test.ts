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
    const period = { startMonth: "2026-07", endMonth: "2026-12" };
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
              type: "tool-enrollmentsByMonth",
              toolCallId: "call",
              state: "output-available",
              input: period,
              output: {
                ...period,
                fictitious: true,
                months: [],
                total: 1,
                rows: [
                  { studentName: "private", className: "class", id: "id", enrolledOn: "date" },
                ],
              },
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
      { type: "data-chart-placeholder", data: "enrollmentsByMonth" },
      { type: "text", text: "Resposta" },
    ]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
