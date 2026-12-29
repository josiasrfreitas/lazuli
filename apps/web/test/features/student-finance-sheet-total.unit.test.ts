import assert from "node:assert/strict";
import test from "node:test";
import { linesOf } from "~/features/students/finance/sheet-total";
import type { SheetTotals } from "~/features/students/finance/sheet-totals";

type Extra = SheetTotals["extras"][number];
const extra = ([name, cents]: [string, number], kind: Extra["kind"] = "OTHER"): Extra => ({
  id: `${kind}-${name}-${cents}`,
  kind,
  name,
  cents,
  open: cents === 0,
});
const lines = (extras: Extra[]): string[] =>
  linesOf({
    tuition: 300_000,
    count: 12,
    extras,
    total: 0,
    onTime: 0,
    received: 0,
    missing: 0,
    free: false,
  })
    .slice(1)
    .map((line) => line.join(" | ").replaceAll("\u00A0", " "));

void test("a loose charge is told by the name typed in it", () => {
  assert.deepEqual(lines([extra(["Entrada", 45_000]), extra(["Prova", 8000])]), [
    "Entrada | R$ 450,00",
    "Prova | R$ 80,00",
  ]);
});

void test("the same name adds up in one line, and the ones without a name stay together", () => {
  const rows = [
    extra(["Entrada", 45_000]),
    extra(["", 1000]),
    extra([" Entrada ", 5000]),
    extra(["", 2000]),
  ];
  assert.deepEqual(lines(rows), ["Entrada, 2 | R$ 500,00", "2 avulsas | R$ 30,00"]);
  assert.deepEqual(lines([extra(["", 0])]), ["1 avulsa | sem valor"]);
});

void test("one book is told by its name, and several by how many they are", () => {
  const book = extra(["Speed 2", 34_200], "MATERIAL");
  assert.deepEqual(lines([book]), ["Speed 2 | R$ 342,00"]);
  assert.deepEqual(lines([book, extra(["Speed 3", 34_200], "MATERIAL")]), ["2 livros | R$ 684,00"]);
});
