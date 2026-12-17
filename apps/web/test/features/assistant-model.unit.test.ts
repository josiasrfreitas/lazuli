import assert from "node:assert/strict";
import { it } from "node:test";
import type { AnswerEvent, AssistantColumn, ResultWindow } from "@lazuli/api";

import {
  chartModel,
  type ChartModel,
  type ChartRequest,
} from "../../src/features/assistant/chart-model.js";
import { columnLabel, formatCell, presentAll } from "../../src/features/assistant/columns.js";
import { httpEngine } from "../../src/features/assistant/http-engine.js";
import { sortRows } from "../../src/features/assistant/recorded/sort.js";
import {
  applyEvent,
  startTurn,
  stopTurn,
  turnText,
  type Turn,
} from "../../src/features/assistant/turn.js";

function after(events: readonly AnswerEvent[], from = startTurn("turn", "Pergunta")): Turn {
  let turn = from;
  for (const event of events) turn = applyEvent(turn, event);
  return turn;
}
const text = (position: number, delta: string): AnswerEvent => ({ type: "text", position, delta });
const plain = (value: string): string => value.replaceAll(/\s/gu, " ");

void it("keeps the parts in their order even when one arrives late", () => {
  const turn = after([
    text(2, "Depois."),
    {
      type: "part",
      position: 1,
      part: {
        type: "table",
        width: "full",
        style: null,
        result: "r1",
        columns: ["aluno"],
        title: "Lista",
      },
    },
    text(0, "Antes"),
    text(0, " disso."),
    { type: "done" },
  ]);
  assert.deepEqual(
    turn.parts.map((part) => part.type),
    ["text", "table", "text"],
  );
  assert.equal(turnText(turn), "Antes disso.\n\nDepois.");
  assert.equal(turn.status, "done");
});

void it("says what is being read until the answer starts", () => {
  const reading = after([{ type: "reading", source: "lista_turmas", subject: "turmas" }]);
  assert.deepEqual(reading.progress, { step: "reading", subject: "turmas" });
  assert.equal(after([text(0, "São")], reading).progress, null);
});

void it("keeps what had arrived and ignores late events once stopped", () => {
  const stopped = stopTurn(after([text(0, "São 19")]));
  const late = after([text(0, " turmas"), { type: "done" }], stopped);
  assert.equal(late.status, "stopped");
  assert.equal(turnText(late), "São 19");
});

void it("finishes on a visual alone and rejects an omitted or blank answer", () => {
  const visual = after([
    {
      type: "part",
      position: 0,
      part: {
        type: "table",
        width: "full",
        style: null,
        result: "r1",
        title: "Turmas",
        columns: ["turma"],
      },
    },
    { type: "done" },
  ]);
  assert.equal(visual.status, "done");
  assert.equal(after([text(0, "  "), { type: "done" }]).status, "failed");
  const turn = after([{ type: "omitted", position: 0 }, { type: "done" }]);
  assert.equal(turn.status, "failed");
});

void it("reads the server's labels and codes, and a calculated column by its own name", () => {
  // A list nobody here has heard of: its words all come with the window.
  const novel: AssistantColumn = {
    name: "estado_do_xyz",
    type: "text",
    label: "Estado do armário",
    values: { LOCKED: "Trancado" },
  };
  assert.equal(presentAll([novel])[0]?.label, "Estado do armário");
  assert.equal(formatCell("LOCKED", novel), "Trancado");
  assert.equal(formatCell("toString", novel), "toString");
  assert.equal(columnLabel("atraso_reais"), "Atraso");
  assert.equal(columnLabel("media_por_mes"), "Média por mês");
  assert.equal(columnLabel("r2_proxima_reposicao"), "Proxima reposição");
  const pivot = presentAll([{ name: "p0", type: "number", label: "2026-03" }]);
  assert.match(pivot[0]?.label ?? "", /mar/iu);
  const repeated = presentAll([
    { name: "aluno", type: "text" },
    { name: "r1_aluno", type: "text" },
  ]);
  assert.deepEqual(
    repeated.map((one) => one.label),
    ["Aluno", "Aluno (2)"],
  );
});

function cell(value: string | number | boolean | null, column: AssistantColumn): string {
  return plain(formatCell(value, column));
}

void it("writes money, dates, shares and absences as a Brazilian reader expects", () => {
  assert.equal(cell(1234.5, { name: "valor", type: "number", unit: "reais" }), "R$ 1.234,50");
  assert.equal(cell(38_950, { name: "valor", type: "number", unit: "centavos" }), "R$ 389,50");
  assert.equal(cell("2026-12-16", { name: "data", type: "date" }), "16/12/2026");
  assert.match(cell(0.25, { name: "presenca", type: "number", unit: "ratio" }), /^25(,0)?\s?%$/u);
  assert.equal(cell(null, { name: "data", type: "date" }), "—");
  assert.equal(cell(false, { name: "com_vaga", type: "boolean" }), "Não");
});

function windowOf(labels: readonly string[], total = labels.length): ResultWindow {
  return {
    name: "r1",
    columns: [
      { name: "mes", type: "text" },
      { name: "valor", type: "number", unit: "centavos" },
    ],
    rows: labels.map((mes, index) => ({ mes, valor: (index + 1) * 100 })),
    total,
    filters: {},
    cut: false,
  };
}
type Axes = Pick<ChartRequest, "x" | "y">;
/** The axes travel as a pair: `x` and `y` are the contract's names. */
function chart(axes: readonly [string, string], window: ResultWindow): ChartModel | null {
  const [category, measure] = axes;
  const named = new Map([
    ["x", category],
    ["y", measure],
  ]);
  const part: Omit<ChartRequest, "x" | "y"> = {
    type: "chart",
    width: "full",
    style: null,
    form: "bar",
    extra: [],
    split: null,
    result: "r1",
    title: "Valor",
  };
  return chartModel(Object.assign(part, Object.fromEntries(named) as Axes), window);
}
const AXES = ["mes", "valor"] as const;

void it("draws time as a line, everything else as bars, in the unit the reader sees", () => {
  const months = chart(AXES, windowOf(["2026-01", "2026-02", "2026-03"]));
  assert.equal(months?.block.series[0]?.mark, "line");
  assert.deepEqual(
    months?.rows.map((row) => row.value),
    [1, 2, 3],
  );
  assert.equal(chart(AXES, windowOf(["2026-01", "2026-02"]))?.block.series[0]?.mark, "bar");
  assert.equal(chart(AXES, windowOf(["A", "B", "C"]))?.block.series[0]?.mark, "bar");
});

void it("says how many categories were left out and refuses what cannot be drawn", () => {
  const many = chart(
    AXES,
    windowOf(Array.from({ length: 40 }, (_item, index) => `T${String(index)}`)),
  );
  assert.deepEqual([many?.shown, many?.total], [24, 40]);
  assert.equal(chart(["mes", "mes"], windowOf(["A"])), null);
  assert.equal(chart(["turma", "valor"], windowOf(["A"])), null);
});

function ordered(
  column: AssistantColumn,
  values: readonly (string | number | boolean | null)[],
): string[] {
  const rows = values.map((value) => ({ [column.name]: value }));
  return sortRows(rows, { column, direction: "asc" }).map((row) =>
    plain(formatCell(row[column.name], column)),
  );
}

void it("sorts words as they are read, not as they are stored", () => {
  const method: AssistantColumn = {
    name: "metodo",
    type: "text",
    values: { PIX: "Pix", CASH: "Dinheiro", CREDIT: "Cartão de crédito" },
  };
  // Stored, CASH comes before CREDIT; read, "Cartão" comes before "Dinheiro".
  assert.deepEqual(ordered(method, ["PIX", "CASH", null, "CREDIT"]), [
    "Cartão de crédito",
    "Dinheiro",
    "Pix",
    "—",
  ]);
  const rows = [{ metodo: "CASH" }, { metodo: null }, { metodo: "PIX" }];
  assert.deepEqual(
    sortRows(rows, { column: method, direction: "desc" }).map((row) => row.metodo),
    ["PIX", "CASH", null],
  );
  assert.deepEqual(ordered({ name: "com_vaga", type: "boolean" }, [true, false]), ["Não", "Sim"]);
});

void it("sorts numbers and dates by value, not by their text", () => {
  assert.deepEqual(ordered({ name: "vagas", type: "number" }, [10, 9, 100]), ["9", "10", "100"]);
  assert.deepEqual(
    ordered({ name: "data", type: "date" }, ["2026-12-01", "2026-02-20", "2025-12-31"]),
    ["31/12/2025", "20/02/2026", "01/12/2026"],
  );
  assert.deepEqual(ordered({ name: "mes", type: "text", unit: "month" }, ["2026-04", "2026-01"]), [
    plain(formatCell("2026-01", { name: "mes", type: "text" })),
    plain(formatCell("2026-04", { name: "mes", type: "text" })),
  ]);
});

void it("takes a refusal as certain and a proxy in trouble as an answer that may exist", async (context) => {
  let response = new Response(null, { status: 403 });
  context.mock.method(globalThis, "fetch", () => Promise.resolve(response));
  const input = { conversation: "local", turn: "turn", question: "Pergunta" };
  const ask = async (): Promise<AnswerEvent[]> => {
    const events: AnswerEvent[] = [];
    for await (const event of httpEngine("/fixture").answer(input, new AbortController().signal))
      events.push(event);
    return events;
  };
  assert.deepEqual(await ask(), [{ type: "failed", reason: "failed" }]);
  response = new Response(null, { status: 504 });
  await assert.rejects(ask(), /Answer lost/u);
});
