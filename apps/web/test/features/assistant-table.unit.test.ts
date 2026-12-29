import assert from "node:assert/strict";
import { it } from "node:test";

import type { AssistantColumn, AssistantRow } from "@lazuli/api";

import {
  ambiguousNames,
  fitColumns,
  measureColumns,
  neededWidth,
  writtenIn,
  type Fit,
} from "../../src/features/assistant/table-fit";
import {
  groupedLines,
  groupRows,
  roomIn,
  scaleOf,
  spanFor,
} from "../../src/features/assistant/table-view";

/** Seven pixels a letter: enough to tell what fits from what does not. */
const ruler = (text: string): number => text.length * 7;

const student: AssistantColumn = { name: "aluno", type: "text", label: "Aluno" };
const note: AssistantColumn = { name: "descricao", type: "text", label: "Descrição" };
const owed: AssistantColumn = {
  name: "saldo_reais",
  type: "number",
  unit: "BRL",
  label: "Saldo devedor",
};
const columns = [student, note, owed];
const rows: AssistantRow[] = [
  {
    aluno: "Ana Beatriz Cavalcante Exemplo",
    descricao: "Combinou pagar as duas parcelas juntas na próxima semana",
    saldo_reais: 1234.5,
  },
  { aluno: "Bruno Modelo", descricao: "Sem retorno", saldo_reais: 80 },
];
const measured = measureColumns(
  { columns, rows, bars: [], strong: null, totals: {}, ambiguous: new Set() },
  ruler,
);

function total({ widths }: Fit): number {
  return widths.reduce((sum, width) => sum + width, 0);
}

void it("shortens nothing where everything fits", () => {
  const fit = fitColumns(measured, neededWidth(measured) + 30);
  assert.equal(fit.scrolls, false);
  assert.equal(fit.shortened.size, 0);
  assert.ok(total(fit) <= neededWidth(measured) + 30);
});

void it("fills the card to its edges when the columns need less", () => {
  for (const room of [neededWidth(measured) + 301, neededWidth(measured)])
    assert.equal(total(fitColumns(measured, room)), room);
});

void it("shortens names and texts before it scrolls, and never a value", () => {
  const room = 420;
  const fit = fitColumns(measured, room);
  assert.equal(fit.scrolls, false);
  assert.ok(total(fit) <= room);
  assert.ok(fit.shortened.has("aluno"));
  const money = fit.widths[2] ?? 0;
  assert.equal(
    writtenIn("R$ 1.234,50", { width: money, shortened: false, ambiguous: new Set(), ruler }).cut,
    false,
  );
});

void it("scrolls when not even the shortest fits, and keeps room beside the first column", () => {
  const fit = fitColumns(measured, 240);
  assert.equal(fit.scrolls, true);
  assert.ok((fit.widths[0] ?? 0) <= 112);
});

void it("drops the middle names, unless two people would read the same", () => {
  const ambiguous = ambiguousNames([
    "Ana Maria Exemplo",
    "Ana Luiza Exemplo",
    "Davi de Lima Modelo",
  ]);
  const options = { width: 400, shortened: true, ambiguous, ruler };
  assert.equal(writtenIn("Ana Maria Exemplo", options).name, null);
  assert.deepEqual(writtenIn("Davi de Lima Modelo", options).name, {
    first: "Davi",
    middle: "de Lima",
    last: "Modelo",
  });
});

void it("takes the narrowest card that holds the table", () => {
  const short = measureColumns(
    { columns: [owed], rows, bars: [], strong: null, totals: {}, ambiguous: new Set() },
    ruler,
  );
  const room = { width: 1088, rem: 16, half: false };
  assert.equal(spanFor(short, { ...room, paged: false }), "narrow");
  assert.equal(spanFor(short, { ...room, paged: true }), "medium");
  assert.equal(spanFor(short, { ...room, paged: false, half: true }), "wide");
});

void it("leaves the column only when the columns do not fit with their headings in two lines", () => {
  const card = { width: 1088, rem: 16, half: false, paged: false };
  const heading = "Valor original da parcela";
  const many = (count: number): AssistantColumn[] =>
    Array.from({ length: count }, (_column, index) => ({
      ...owed,
      name: `valor_${String(index)}`,
      label: heading,
    }));
  const spanOf = (count: number): string => {
    const asked = many(count);
    const row = Object.fromEntries(asked.map((column) => [column.name, 1234.5]));
    const shape = { columns: asked, rows: [row], bars: [], strong: null, totals: {} };
    return spanFor(measureColumns({ ...shape, ambiguous: new Set() }, ruler), card);
  };
  assert.deepEqual(
    [2, 5, 8].map((one) => spanOf(one)),
    ["narrow", "column", "wide"],
  );
});

void it("gives a table sixty rem before it leaves the column, and the phone's own width there", () => {
  assert.equal(roomIn("column", { width: 1088, rem: 16 }), 954);
  assert.equal(roomIn("column", { width: 342, rem: 16 }), 336);
});

void it("names a group again on the page where it goes on, with its whole count", () => {
  const stage: AssistantColumn = { name: "estagio", type: "text", label: "Estágio" };
  const all = ["A", "B", "A", "A"].map((estagio, id) => ({ estagio, id }));
  const groups = groupRows(all, stage);
  const page = (offset: number): string[] =>
    groupedLines(groups, { offset, limit: 2 }).map((line) =>
      line.type === "group" ? `${line.label}:${String(line.count)}` : String(line.row.id),
    );
  assert.deepEqual(page(0), ["A:3", "0", "2"]);
  assert.deepEqual(page(2), ["A:3", "3", "B:1", "1"]);
});

void it("draws bars from zero, on both sides of it when there are debts", () => {
  assert.deepEqual(scaleOf([{ saldo_reais: 10 }, { saldo_reais: -4 }], owed), { min: -4, max: 10 });
  assert.deepEqual(scaleOf([{ saldo_reais: 10 }, { saldo_reais: 6 }], owed), { min: 0, max: 10 });
});
