import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { axisMoney, axisMonth } from "../../src/features/analytics/blocks/format.js";
import {
  changeOver,
  closedTotal,
  daysOf,
  latePayables,
  debtors,
  moneyMonths,
  overdueDates,
  periodFrom,
  receivedCents,
  resultCents,
  rollingMonths,
  splitPartial,
  topWithRest,
  balanceTicks,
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

void describe("janela de meses", () => {
  void it("cruza a virada do ano em janeiro", () => {
    const months = rollingMonths("2027-01-02", 12);
    assert.equal(months.length, 12);
    assert.equal(months[0], "2026-02");
    assert.equal(months.at(-1), "2027-01");
  });

  void it("aceita só os períodos oferecidos", () => {
    assert.equal(periodFrom("24"), 24);
    assert.equal(periodFrom("7"), 12);
    assert.equal(periodFrom(null), 12);
  });

  void it("dá o primeiro e o último dia do mês, com fevereiro bissexto", () => {
    assert.deepEqual(daysOf("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  });
});

void describe("meses de dinheiro", () => {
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

  void it("deixa de fora os meses antes do primeiro registro", () => {
    assert.deepEqual(
      rows.map((row) => row.month),
      ["2026-10", "2026-11", "2026-12"],
    );
  });

  void it("nunca liga o mês em curso à linha dos fechados", () => {
    assert.deepEqual(splitPartial(rows, receivedCents), [
      { month: "2026-10", closed: 500, partial: null },
      { month: "2026-11", closed: 700, partial: null },
      { month: "2026-12", closed: null, partial: 100 },
    ]);
  });

  void it("trata mês sem despesa lançada como desconhecido, não como lucro", () => {
    assert.deepEqual(
      rows.map((row) => resultCents(row)),
      [300, null, -200],
    );
    assert.deepEqual(closedTotal(rows, resultCents), { cents: 300, months: 1 });
  });

  void it("não compara quando o mês anterior não tem valor", () => {
    assert.equal(changeOver(150, 100), 0.5);
    assert.equal(changeOver(150, 0), null);
    assert.equal(changeOver(150, null), null);
  });
});

void describe("barras ordenadas", () => {
  void it("soma o resto numa última linha e conserva o total", () => {
    const rows = [5, 9, 3, 1].map((cents) => ({ key: `${cents}`, label: `${cents}`, cents }));
    const top = topWithRest(rows, { limit: 3, rest: "Outras" });
    assert.deepEqual(
      top.map((row) => row.cents),
      [9, 5, 4],
    );
    assert.equal(top.at(-1)?.label, "Outras");
  });

  void it("soma só o que já atrasou das contas a pagar", () => {
    const late = latePayables([
      { band: "Em aberto", openCents: 1000 },
      { band: "Hoje", openCents: 10 },
      { band: "Próximos 7 dias", openCents: 70 },
      { band: "Próximos 30 dias", openCents: 300 },
      { band: "1–30 dias em atraso", openCents: 5 },
      { band: "Mais de 90 dias em atraso", openCents: 6 },
    ]);
    assert.equal(late, 11);
  });

  void it("junta as parcelas de um pagador e ordena pelo saldo", () => {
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

  void it("traduz uma faixa de atraso em vencimentos", () => {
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

void describe("escrita dos eixos", () => {
  void it("não arredonda valores pequenos para 0 mil", () => {
    assert.equal(axisMoney(40_000), "400");
    assert.equal(axisMoney(7_000_000), "70 mil");
    assert.equal(axisMoney(0), "0");
  });

  void it("mostra o ano em janeiro", () => {
    assert.equal(axisMonth("2027-01"), "jan/27");
    assert.equal(axisMonth("2026-12"), "dez");
  });
});

void it("marks an axis that crosses zero at round amounts that cover every month", () => {
  assert.deepEqual(
    balanceTicks([1_146_800, 230_000, -1_783_100]),
    [-2_000_000, -1_000_000, 0, 1_000_000, 2_000_000],
  );
  assert.deepEqual(balanceTicks([300, 600]), [0, 200, 400, 600]);
  assert.deepEqual(balanceTicks([-90]), [-100, -50, 0]);
  assert.deepEqual(balanceTicks([0, 0]), [0]);
});

void it("desempata homônimos na quinta posição pelo ID nas duas ordens de entrada", () => {
  const installment = (id: string, cents: number) => ({
    payer: { id, name: "Homônimo" },
    dueDate: "2026-11-03",
    beneficiaries: [],
    ledger: { overdueDays: 40, collectibleRemainingCents: cents },
  });
  const input = [
    ...Array.from({ length: 4 }, (_, index) => installment(String(index), 20000)),
    installment("a", 5000),
    installment("a", 5000),
    installment("b", 10000),
  ];
  for (const rows of [input, input.toReversed()]) {
    const fifth = debtors(rows, "2026-12-13")[4];
    assert.equal(fifth?.id, "a");
    assert.equal(fifth?.count, 2);
  }
});
