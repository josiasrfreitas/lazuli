import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ChatOwnUsage } from "@lazuli/api";

import { ChatLimitNotice } from "../../src/features/chat-usage/chat-notice.js";
import { chatRefusalOf } from "../../src/features/chat-usage/refusal.js";
import { resetLabel, resetMoment } from "../../src/features/chat-usage/reset-label.js";
import { ChatUsageDetails, ringLabel } from "../../src/features/chat-usage/usage-meters.js";

Object.assign(globalThis, { React });

// Wednesday 2026-12-16, 12:00 in São Paulo.
const NOW = new Date("2026-12-16T15:00:00Z");
const PERSON: ChatOwnUsage = {
  window: { fraction: 0.85, reached: false, resetsAt: "2026-12-16T17:10:00.000Z" },
  week: { fraction: 1, reached: true, resetsAt: "2026-12-21T03:00:00.000Z" },
  blockedBy: "week",
  exempt: false,
  plan: { key: "luna", label: "Luna" },
};

void it("says when a limit renews in plain language", () => {
  assert.equal(resetLabel("2026-12-16T17:10:00.000Z", NOW), "renova em 2 h 10 min");
  assert.equal(resetLabel("2026-12-16T15:25:00.000Z", NOW), "renova em 25 min");
  assert.equal(resetLabel("2026-12-21T03:00:00.000Z", NOW), "renova na segunda-feira");
  assert.equal(resetLabel(null, NOW), "começa com a próxima pergunta");
  assert.equal(resetMoment("2026-12-16T17:10:00.000Z", NOW), "às 14:10");
  assert.equal(resetMoment("2026-12-21T03:00:00.000Z", NOW), "segunda-feira às 00:00");
});

void it("names the ring after the week, the only limit", () => {
  assert.equal(ringLabel(PERSON), "Uso do chat: 100% da semana");
  const early = { ...PERSON, week: { ...PERSON.week, fraction: 0.04, reached: false } };
  assert.equal(ringLabel(early), "Uso do chat: 4% da semana");
});

void it("discloses the week's share and renewal to a regular person, never tokens or money", () => {
  const html = renderToStaticMarkup(<ChatUsageDetails now={NOW} usage={PERSON} />);
  assert.match(html, /Semana/u);
  assert.match(html, /100%/u);
  assert.match(html, /Limite atingido/u);
  assert.match(html, /renova na segunda-feira/u);
  assert.doesNotMatch(html, /Janela de 5 horas|tokens|US\$|não bloqueia|Cota/u);
});

void it("adds tokens, dollars, the allowance and the exemption for a SYSTEM_ADMIN", () => {
  const amounts = { usedTokens: 85_000, limitTokens: 100_000, estimatedCostUsd: 0.0123 };
  const html = renderToStaticMarkup(
    <ChatUsageDetails
      allowance={{ fraction: 0.14, usedCostUsd: 0.0035 }}
      now={NOW}
      usage={{
        ...PERSON,
        blockedBy: null,
        exempt: true,
        amounts: { window: amounts, week: amounts },
      }}
    />,
  );
  assert.match(html, /85\.000 de 100\.000 tokens/u);
  assert.doesNotMatch(html, /Janela de 5 horas/u);
  assert.match(html, /US\$/u);
  assert.match(html, /Cota diária da escola.*14%.*usada/u);
  assert.match(html, /não bloqueia SYSTEM_ADMIN/u);
});

void it("reads the typed refusal of the chat route and ignores other failures", () => {
  const body = {
    code: "CHAT_LIMIT_REACHED",
    message: "Você atingiu o limite de uso do chat.",
    limit: "window",
    resetsAt: "2026-12-16T17:10:00.000Z",
  };
  const refusal = chatRefusalOf(new Error(JSON.stringify(body)));
  assert.deepEqual(refusal, body);
  assert.equal(chatRefusalOf(new Error("Failed to fetch the chat response.")), null);

  const html = renderToStaticMarkup(
    <ChatLimitNotice now={NOW} reached={{ limit: "window", resetsAt: body.resetsAt }} />,
  );
  assert.match(html, /limite da janela de 5 horas/u);
  assert.match(html, /O chat volta a responder às 14:10/u);
});
