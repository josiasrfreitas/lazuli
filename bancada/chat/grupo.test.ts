import { test } from "node:test";
import assert from "node:assert/strict";
import { debtGroups, grupo } from "./grupo.js";
test("acordos prevalecem sobre a origem e os saldos fecham por pagador e no total", () => {
  const negotiated = new Set(["2", "5"]);
  const rows = [125.25, 237.08, 231, 234, 520].map((saldo_reais, i) => {
    const r = {
      saldo_reais,
      parcela: String(i + 1),
      tipo: i < 2 ? "TUITION" : "MATERIAL",
      pagador: i < 3 ? "A" : "B",
    };
    return { ...r, grupo: grupo(r, negotiated) };
  });
  assert.deepEqual(
    rows.map((r) => r.grupo),
    ["normal", "acordo", "outra", "outra", "acordo"],
  );
  const grouped = debtGroups(rows, ["grupo", "pagador"]);
  for (const id of ["A", "B", null]) {
    const total = rows
      .filter((r) => !id || r.pagador === id)
      .reduce((s, r) => s + Math.round(100 * r.saldo_reais), 0);
    assert.equal(
      grouped
        .filter((r) => !id || r.pagador === id)
        .reduce((s, r) => s + Math.round(100 * Number(r["parcela.saldo_reais"])), 0),
      total,
    );
  }
});
