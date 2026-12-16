import { test } from "node:test";
import assert from "node:assert/strict";
import { Pseudonyms } from "./pseudonyms.js";
const mask = (q: string) =>
  new Pseudonyms({ today: "2026-12-14", shareTraffic: false }).maskText(q, []).text;
test("preserva datas, horários e valores de negócio", () => {
  for (const value of [
    "1/11",
    "01/11/26",
    "01/11/2026",
    "01-11-2026",
    "2026-11-01",
    "14h30",
    "14:30",
    "R$ 1.250,00",
    "R$ 123.456,78",
    "1.250,00",
    "75,5%",
    "12 parcelas de 350",
    "2026.2",
    "TC1-SEG/QUA-14:00",
    "01/11/2026 14:30",
  ])
    assert.equal(mask(value), value);
});
test("oculta dados de contato e documentos sem consumir a data vizinha", () => {
  for (const value of [
    "123.456.789-00",
    "12345678900",
    "12.345.678/0001-90",
    "(11) 99999-0000",
    "contato@example.org",
  ]) {
    const text = mask(value + " em 01/11/2026")!;
    assert.ok(text.includes("[oculto]") && text.endsWith("01/11/2026") && !text.includes(value));
  }
});
