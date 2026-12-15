import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { payableBands } from "../../src/features/analytics/blocks/balance-blocks.js";
import { axisMoney, axisMonth } from "../../src/features/analytics/blocks/format.js";
import {
  changeOver,
  closedTotal,
  daysOf,
  debtors,
  moneyMonths,
  overdueDates,
  periodFrom,
  receivedCents,
  resultCents,
  rollingMonths,
  splitPartial,
  topWithRest,
} from "../../src/features/analytics/blocks/money-model.js";

const month = (
  key: string,
  values: Partial<Parameters<typeof moneyMonths>[0]["current"]> = {},
): Parameters<typeof moneyMonths>[0]["current"] => ({
  month: key,
  expectedCents: 0,
  receivedCents: 0,
  paidCents: 0,
  hasExpenses: false,
  hasRevenue: false,
  ...values,
});

describe("janela de meses", () => {
  it("cruza a virada do ano em janeiro", () => {
    const months = rollingMonths("2027-01-02", 12);
    assert.equal(months.length, 12);
    assert.equal(months[0], "2026-02");
    assert.equal(months.at(-1), "2027-01");
  });

  it("aceita só os períodos oferecidos", () => {
    assert.equal(periodFrom("24"), 24);
    assert.equal(periodFrom("7"), 12);
    assert.equal(periodFrom(null), 12);
  });

  it("dá o primeiro e o último dia do mês, com fevereiro bissexto", () => {
    assert.deepEqual(daysOf("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  });
});

describe("meses de dinheiro", () => {
  const rows = moneyMonths({
    closed: [
      month("2026-09"),
      month("2026-10", { hasRevenue: true, receivedCents: 500, hasExpenses: true, paidCents: 200 }),
      month("2026-11", { hasRevenue: true, receivedCents: 700 }),
    ],
    current: month("2026-12", {
      hasRevenue: true,
      receivedCents: 100,
      hasExpenses: true,
      paidCents: 300,
    }),
  });

  it("deixa de fora os meses antes do primeiro registro", () => {
    assert.deepEqual(
      rows.map((row) => row.month),
      ["2026-10", "2026-11", "2026-12"],
    );
  });

  it("nunca liga o mês em curso à linha dos fechados", () => {
    assert.deepEqual(splitPartial(rows, receivedCents), [
      { month: "2026-10", closed: 500, partial: null },
      { month: "2026-11", closed: 700, partial: null },
      { month: "2026-12", closed: null, partial: 100 },
    ]);
  });

  it("trata mês sem despesa lançada como desconhecido, não como lucro", () => {
    assert.deepEqual(rows.map(resultCents), [300, null, -200]);
    assert.deepEqual(closedTotal(rows, resultCents), { cents: 300, months: 1 });
  });

  it("não compara quando o mês anterior não tem valor", () => {
    assert.equal(changeOver(150, 100), 0.5);
    assert.equal(changeOver(150, 0), null);
    assert.equal(changeOver(150, null), null);
  });
});

describe("barras ordenadas", () => {
  it("soma o resto numa última linha e conserva o total", () => {
    const rows = [5, 9, 3, 1].map((cents) => ({ key: `${cents}`, label: `${cents}`, cents }));
    const top = topWithRest(rows, { limit: 3, rest: "Outras" });
    assert.deepEqual(
      top.map((row) => row.cents),
      [9, 5, 4],
    );
    assert.equal(top.at(-1)?.label, "Outras");
  });

  it("separa as faixas a pagar, que na leitura se sobrepõem", () => {
    const bands = payableBands([
      { band: "Em aberto", openCents: 1000 },
      { band: "Hoje", openCents: 10 },
      { band: "Próximos 7 dias", openCents: 70 },
      { band: "Próximos 30 dias", openCents: 300 },
      { band: "1–30 dias em atraso", openCents: 5 },
      { band: "Mais de 90 dias em atraso", openCents: 6 },
    ]);
    assert.deepEqual(bands, { late: 11, today: 10, week: 70, month: 230 });
  });

  it("junta as parcelas de um pagador e ordena pelo saldo", () => {
    const row = (
      id: string,
      { dueDate, cents }: { dueDate: string; cents: number },
    ): Parameters<typeof debtors>[0][number] => ({
      payer: { id, name: `Pagador ${id}` },
      dueDate,
      ledger: { collectibleRemainingCents: cents },
    });
    const list = debtors(
      [
        row("a", { dueDate: "2026-12-05", cents: 100 }),
        row("b", { dueDate: "2026-11-30", cents: 250 }),
        row("a", { dueDate: "2026-10-16", cents: 200 }),
      ],
      "2026-12-15",
    );
    assert.deepEqual(list, [
      { id: "a", name: "Pagador a", cents: 300, count: 2, days: 60 },
      { id: "b", name: "Pagador b", cents: 250, count: 1, days: 15 },
    ]);
  });

  it("traduz uma faixa de atraso em vencimentos", () => {
    assert.deepEqual(overdueDates("2026-12-15", { from: 1, to: 30 }), {
      from: "2026-11-15",
      to: "2026-12-14",
    });
    assert.deepEqual(overdueDates("2026-12-15", { from: 91, to: null }), {
      from: null,
      to: "2026-09-15",
    });
  });
});

describe("escrita dos eixos", () => {
  it("não arredonda valores pequenos para 0 mil", () => {
    assert.equal(axisMoney(40_000), "400");
    assert.equal(axisMoney(7_000_000), "70 mil");
    assert.equal(axisMoney(0), "0");
  });

  it("mostra o ano em janeiro", () => {
    assert.equal(axisMonth("2027-01"), "jan/27");
    assert.equal(axisMonth("2026-12"), "dez");
  });
});
