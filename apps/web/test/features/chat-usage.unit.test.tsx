import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ChatOwnUsage } from "@lazuli/api";

import { ChatLimitNotice } from "../../src/features/chat-usage/chat-notice.js";
import { chatRefusalOf } from "../../src/features/chat-usage/refusal.js";
import { resetLabel, resetMoment } from "../../src/features/chat-usage/reset-label.js";
import {
  ChatUsageDetails,
  ChatUsagePopover,
  ringLabel,
} from "../../src/features/chat-usage/usage-meters.js";
import { translate } from "../../src/i18n/english.js";

Object.assign(globalThis, { React });

// Wednesday 2026-12-16, 12:00 in São Paulo.
const NOW = new Date("2026-12-16T15:00:00Z");
const FULL = { fraction: 1, reached: true, resetsAt: "2026-12-21T03:00:00.000Z" };
const PERSON: ChatOwnUsage = {
  available: false,
  week: FULL,
  providers: [{ provider: "openai", week: FULL }],
  blockedBy: "week",
};

void it("says when a limit renews in plain language", () => {
  assert.equal(resetLabel("2026-12-16T17:10:00.000Z", NOW), "renova em 2 h 10 min");
  assert.equal(resetLabel("2026-12-16T15:25:00.000Z", NOW), "renova em 25 min");
  assert.equal(resetLabel("2026-12-21T03:00:00.000Z", NOW), "renova na segunda-feira");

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
  assert.doesNotMatch(html, /tokens|US\$|não bloqueia|Cota/u);
});

void it("adds amounts in dollars, the allowance and the exemption for a SYSTEM_ADMIN", () => {
  const openai = { limitUsd: 4.25, estimatedCostUsd: 0.0123 };
  const amounts = { openai, anthropic: { limitUsd: 9, estimatedCostUsd: 3 } };
  const html = renderToStaticMarkup(
    <ChatUsageDetails
      allowance={{ fraction: 0.14, usedCostUsd: 0.0035 }}
      now={NOW}
      usage={{
        ...PERSON,
        blockedBy: null,
      }}
      amounts={amounts}
    />,
  );
  assert.match(html, /0,0123 de .*4,2500/u);
  assert.match(html, /US\$/u);
  assert.match(html, /Cota diária da escola.*14%.*usada/u);
  assert.match(html, /não bloqueia SYSTEM_ADMIN/u);
  assert.doesNotMatch(html, /9,0000|OpenAI|Anthropic/u);
});

function both(openai: number, anthropic: number): ChatOwnUsage {
  const week = (fraction: number): ChatOwnUsage["week"] => ({
    ...FULL,
    fraction,
    reached: fraction >= 1,
  });
  return {
    available: true,
    blockedBy: null,
    week: week(openai),
    providers: [
      { provider: "openai", week: week(openai) },
      { provider: "anthropic", week: week(anthropic) },
    ],
  };
}

function arcs(usage: ChatOwnUsage): (string | undefined)[] {
  const html = renderToStaticMarkup(<ChatUsagePopover now={NOW} usage={usage} />);
  return [...html.matchAll(/lz-usage-ring-arc (stroke-[\w-]+)/gu)].map((match) => match[1]);
}

void it("draws one ring inside the other, with both values in its name", () => {
  const draw = (usage: ChatOwnUsage): string =>
    renderToStaticMarkup(<ChatUsagePopover now={NOW} usage={usage} />);
  const pair = draw(both(0.37, 0.12));
  assert.equal(pair.match(/<svg/gu)?.length, 1);
  assert.match(pair, /<svg[^>]+OpenAI 37% da semana, Anthropic 12% da semana[^>]+role="img"/u);
  assert.match(draw(PERSON), /<svg[^>]+aria-valuenow="100"[^>]+role="meter"/u);
});

void it("draws a ring per provider and keeps the single ring of one provider", () => {
  assert.deepEqual(arcs(both(0.37, 0.12)), ["stroke-primary", "stroke-usage-alternate"]);
  assert.deepEqual(arcs({ ...PERSON, week: { ...FULL, fraction: 0.37, reached: false } }), [
    "stroke-primary",
  ]);
  assert.deepEqual(arcs({ ...PERSON, providers: [] }), ["stroke-destructive"]);
});

void it("warns near and at the limit in each ring on its own", () => {
  assert.deepEqual(arcs(both(0.86, 0.12)), ["stroke-warning", "stroke-usage-alternate"]);
  assert.deepEqual(arcs(both(0.37, 0.86)), ["stroke-primary", "stroke-warning"]);
  assert.deepEqual(arcs(both(1, 0.12)), ["stroke-destructive", "stroke-usage-alternate"]);
  assert.deepEqual(arcs(both(0.37, 1)), ["stroke-primary", "stroke-destructive"]);
});

void it("names both weeks in the button, in Portuguese and English", () => {
  const label = ringLabel(both(0.37, 1));
  assert.equal(label, "Uso do chat: OpenAI 37% da semana, Anthropic 100% da semana");
  assert.equal(translate(label), "Chat usage: OpenAI 37% of the week, Anthropic 100% of the week");
  assert.equal(translate(ringLabel(PERSON)), "Chat usage: 100% of the week");
  assert.equal(translate("renova na segunda-feira"), "renews on Monday");
  assert.equal(translate("renova em 2 h 10 min"), "renews in 2 h 10 min");
});

void it("gives each provider a line, with money only for a SYSTEM_ADMIN", () => {
  const usage = both(0.37, 1);
  const staff = renderToStaticMarkup(<ChatUsageDetails now={NOW} usage={usage} />);
  const text = staff.replaceAll(/<[^>]+>/gu, "");
  assert.match(
    text,
    /OpenAI · 37% · renova na segunda-feiraAnthropic · 100% · Limite atingido · renova na segunda-feira/u,
  );
  assert.doesNotMatch(text, /US\$|Cota|Semana|Perto/u);
  assert.deepEqual(
    [...staff.matchAll(/data-provider-icon="(\w+)"/gu)].map((match) => match[1]),
    ["openai", "anthropic"],
  );
  const near = renderToStaticMarkup(<ChatUsageDetails now={NOW} usage={both(0.86, 0.12)} />);
  assert.match(
    near.replaceAll(/<[^>]+>/gu, ""),
    /OpenAI · 86% · Perto do limite · renova.*Anthropic · 12% · renova/u,
  );
  assert.equal(translate("Perto do limite"), "Near the limit");

  const admin = renderToStaticMarkup(
    <ChatUsageDetails
      allowance={{ fraction: 0.14, usedCostUsd: 0.0035 }}
      amounts={{
        openai: { limitUsd: 4.25, estimatedCostUsd: 0.0123 },
        anthropic: { limitUsd: 9, estimatedCostUsd: 3 },
      }}
      now={NOW}
      usage={usage}
    />,
  ).replaceAll(/<[^>]+>/gu, "");
  assert.match(admin, /OpenAI.*0,0123 de .*4,2500.*Cota diária.*Anthropic.*3,0000 de .*9,0000/u);
});

void it("reads the typed refusal of the chat route and ignores other failures", () => {
  const body = {
    code: "CHAT_LIMIT_REACHED",
    message: "Você atingiu o limite de uso do chat.",
    limit: "month",
    resetsAt: "2027-01-01T03:00:00.000Z",
  };
  const refusal = chatRefusalOf(new Error(JSON.stringify(body)));
  assert.deepEqual(refusal, body);
  assert.equal(chatRefusalOf(new Error("Failed to fetch the chat response.")), null);

  const html = renderToStaticMarkup(
    <ChatLimitNotice now={NOW} reached={{ limit: "month", resetsAt: body.resetsAt }} />,
  );
  assert.match(html, /limite mensal do chat/u);
  assert.match(html, /O chat volta a responder 1 de janeiro às 00:00/u);
});
