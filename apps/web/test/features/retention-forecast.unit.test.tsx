import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { exitReasonsPlaced } from "../../src/features/analytics/blocks/exit-reasons-block.js";
import { RetentionBody } from "../../src/features/analytics/cards/retention-card.js";
import {
  retentionState,
  type ForecastRead,
} from "../../src/features/analytics/cards/retention-state.js";
import type { Period, Retention } from "../../src/features/pedagogical-analytics/model.js";

const first: Period = {
  id: "current",
  period: "2026.2",
  previous: null,
  start: "2026-07-20",
  end: "2027-01-15",
};
const next = { id: "next", period: "2027.1", start: "2027-01-16" };
const current = { id: "current", period: "2026.2" };
const counts = { base: 120, staying: 80, leaving: 10, undecided: 30, entrants: 8 };
const row: Retention = {
  id: "current",
  period: "2026.2",
  previous: "2026.1",
  start: first.start,
  end: first.end,
  groupId: "school",
  label: "Toda a escola",
  base: 0,
  transferred: 0,
  both: 0,
  entrants: 0,
  entrantExits: 0,
  originOnly: 0,
  exited: 0,
  pending: 0,
  terminated: 0,
  due: 0,
  renewed: 0,
};

function shown(
  forecast: ForecastRead,
  { semester = first, retention }: { semester?: Period; retention?: Retention } = {},
): string {
  return renderToStaticMarkup(
    <RetentionBody
      semester={semester}
      state={retentionState({ row: retention, semester, forecast })}
    />,
  );
}

void it("shows the forecast with its balance, and the undecided apart without a percentage", () => {
  const html = shown({ current, next, counts });
  assert.match(html, /Previsão/u);
  assert.match(html, /Começa em 16\/01\/2027/u);
  assert.match(html, /= 118</u);
  assert.match(html, /Os 30 a definir ainda contam nos 118 previstos\./u);
  assert.match(html, /href="\/turmas\/formacao\?semestre=next"[^>]*>A definir/u);
  assert.doesNotMatch(html, /\d%</u);
});

void it("says when the comparison starts, or that the next semester is not registered", () => {
  assert.match(shown({ current, next, counts: null }), /A comparação começa em 16\/01\/2027/u);
  assert.match(shown({ current, next: null, counts: null }), /Falta cadastrar o próximo semestre/u);
});

void it("asks to publish the classes of a semester that started without enrollments", () => {
  const semester = { ...first, previous: "2026.1" };
  const html = shown(
    { current, next: null, counts: null },
    { semester, retention: { ...row, base: 120, originOnly: 120, pending: 120 } },
  );
  assert.match(html, /Falta publicar as turmas de 2026\.2/u);
  assert.doesNotMatch(html, /Permaneceram/u);
});

const middle = { ...first, previous: "2026.1" };
const made = { ...row, base: 10, both: 7, originOnly: 3, exited: 2, pending: 1 };

void it("shows the forecast of three semesters first, and the turn already made apart", () => {
  const html = shown({ current, next, counts }, { semester: middle, retention: made });
  assert.match(html, /Previsão.*2026\.2 → 2027\.1.*Realizado.*2026\.1 → 2026\.2.*Permaneceram/su);
});

void it("keeps only the turn made without a plan, or in a semester already past", () => {
  const unplanned = shown({ current, next, counts: null }, { semester: middle, retention: made });
  const past = shown(
    { current: { id: "later", period: "2027.1" }, next, counts },
    { semester: middle, retention: made },
  );
  assert.match(unplanned, /Permaneceram/u);
  assert.equal(past, unplanned);
  assert.doesNotMatch(unplanned, /Previsão/u);
});

type Exits = Parameters<typeof exitReasonsPlaced>[0];
const nobody = { total: 0, reasons: [] };
const reasonsHtml = (exits: Partial<Exits>): string => {
  const placed = exitReasonsPlaced({
    semesterId: "next",
    leaving: nobody,
    atRisk: nobody,
    ...exits,
  });
  assert.ok(placed && "card" in placed);
  return renderToStaticMarkup(placed.card);
};

void it("draws the reasons in bars, with those not given last", () => {
  const html = reasonsHtml({
    leaving: {
      total: 5,
      reasons: [
        { reason: "FINANCIAL", students: 2 },
        { reason: null, students: 3 },
      ],
    },
  });
  assert.match(html, /Financeiro.*Sem motivo informado/su);
  assert.match(html, /Ninguém com risco ativo\./u);
});

void it("says how many left without a reason instead of drawing a single bar", () => {
  const html = reasonsHtml({ leaving: { total: 4, reasons: [{ reason: null, students: 4 }] } });
  assert.match(html, /4 alunos, todos sem motivo informado/u);
  assert.doesNotMatch(html, /<rect/u);
});

void it("is one line with the way to record when nobody left or is at risk", () => {
  const placed = exitReasonsPlaced({ semesterId: "next", leaving: nobody, atRisk: nobody });
  assert.ok(placed && "quiet" in placed);
  assert.equal(placed.quiet.text, "Nenhuma saída ou risco registrado.");
  assert.equal(placed.quiet.href, "/turmas/formacao?semestre=next");
});
