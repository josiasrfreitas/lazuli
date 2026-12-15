import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChatUIMessage } from "@lazuli/api";
import { renderToStaticMarkup } from "react-dom/server";

import { ChatProgress } from "../../src/features/chat-elements/chat-progress.js";
import { HomeTranscript } from "../../src/features/inicio/answer/home-transcript.js";

const question: ChatUIMessage = {
  id: "q",
  role: "user",
  parts: [{ type: "text", text: "Quantas turmas?" }],
};
const answer = (parts: ChatUIMessage["parts"]): ChatUIMessage => ({
  id: "a",
  role: "assistant",
  parts,
});

function transcript(
  messages: ChatUIMessage[],
  status: "ready" | "submitted" | "streaming",
): string {
  return renderToStaticMarkup(
    <HomeTranscript error={undefined} messages={messages} onRetry={() => {}} status={status} />,
  );
}

void it("holds the answer's place from the question until the answer has something to show", () => {
  for (const html of [
    transcript([question], "submitted"),
    transcript([question, answer([])], "streaming"),
  ]) {
    assert.match(html, /data-answer-pending/u);
    assert.match(html, /role="status"/u);
    assert.match(html, /data-answer-outline="chart"/u);
    // Only the question and the held place: an empty answer would push it down.
    assert.equal(html.match(/data-slot="message"/gu)?.length, 2);
  }
  const begun = transcript([question, answer([{ type: "text", text: "São 19." }])], "streaming");
  assert.doesNotMatch(begun, /data-answer-pending/u);
  assert.match(begun, /São 19\./u);
});

void it("shows a reopened conversation at once", () => {
  const html = transcript([question, answer([{ type: "text", text: "São 19." }])], "ready");
  assert.match(html, /Quantas turmas\?/u);
  assert.match(html, /São 19\./u);
  assert.doesNotMatch(html, /data-answer-outline/u);
});

void it("draws the table once the answer is known to be one", () => {
  assert.match(
    renderToStaticMarkup(<ChatProgress building="table" />),
    /data-answer-outline="table"/u,
  );
});
