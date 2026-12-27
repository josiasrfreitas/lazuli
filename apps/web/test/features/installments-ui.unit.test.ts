import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { FinanceOverduePayerGroup } from "@lazuli/validators";
import { InstallmentsPagination } from "../../src/features/installments/installments-page.js";
import {
  InstallmentsTable,
  installmentColumns,
} from "../../src/features/installments/installments-table.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const COLUMN_COUNT = 11;
const PAYER_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PAYER_TWO_ID = "22222222-2222-4222-8222-222222222222";
const INSTALLMENT_ONE_ID = "66666666-6666-4666-8666-666666666666";

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

function overdueGroup(payerId: string, installmentId: string): FinanceOverduePayerGroup {
  const beneficiaries = [
    { studentId: "33333333-3333-4333-8333-333333333333", fullName: "Ana Ribeiro" },
    { studentId: "44444444-4444-4444-8444-444444444444", fullName: "João Ribeiro" },
  ];
  return {
    payer: { id: payerId, name: "Responsável Homônimo com Nome Muito Longo" },
    installmentCount: 1,
    collectibleBalanceCents: 26_000,
    maxOverdueDays: 14,
    beneficiaries,
    rows: [
      {
        installmentId,
        orderId: "55555555-5555-4555-8555-555555555555",
        origin: "TUITION",
        sequenceNumber: 6,
        scheduleTotal: 12,
        payer: { id: payerId, name: "Responsável Homônimo com Nome Muito Longo" },
        beneficiaries,
        dueDate: "2026-09-01",
        originalAmountCents: 35_000,
        expectedAmountCents: 36_000,
        paidAmountCents: 10_000,
        collectibleBalanceCents: 26_000,
        onTimeAmountCents: null,
        status: "OVERDUE",
        overdueDays: 14,
      },
    ],
  };
}

function overduePaginationMarkup(page: number): string {
  return renderToStaticMarkup(
    createElement(InstallmentsPagination, {
      data: {
        view: "overdue",
        page,
        pageSize: 25,
        pageCount: 2,
        total: 26,
        groups: [],
        counts: { all: 30, paid: 2, overdue: 24 },
      },
      filters: { status: "vencidas", page, pageSize: 50 },
      setPage: () => {},
      setPageSize: () => {},
    }),
  );
}

void test("installment pagination exposes the same size choices as Students", () => {
  const selectable = renderToStaticMarkup(
    createElement(InstallmentsPagination, {
      data: {
        view: "all",
        page: 2,
        pageSize: 25,
        pageCount: 2,
        total: 30,
        rows: [],
        counts: { all: 30, paid: 0, overdue: 0 },
      },
      filters: { status: null, page: 2, pageSize: 25 },
      setPage: () => {},
      setPageSize: () => {},
    }),
  );
  assert.match(selectable, /26–30 de /u);
  assert.match(selectable, /parcelas/u);
  assert.match(selectable, /Itens por página/u);
});
void test("overdue pagination counts payer groups and has no size selector", () => {
  assert.match(overduePaginationMarkup(1), /1–25 de .*26.* pagadores/u);
  assert.match(overduePaginationMarkup(2), /26–26 de .*26.* pagadores/u);
  assert.doesNotMatch(overduePaginationMarkup(1), /Itens por página/u);
});
void test("table retains selection, nine data columns and row actions across loading, empty, filtered and error", () => {
  const base = { error: false, filtered: false, updating: false, onRetry: () => {}, footer: null };
  const loading = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, rows: undefined, updating: true }),
  );
  assert.equal((loading.match(/<th /gu) ?? []).length, COLUMN_COUNT);
  assert.match(loading, /Lista de recebíveis/u);
  assert.match(loading, /aria-busy="true"/u);
  assert.match(loading, />Sequência<\/th>.*>Origem<\/th>/u);
  assert.match(loading, />Pagador</u);
  assert.match(loading, />Beneficiário</u);
  assert.match(loading, />Vencimento</u);
  assert.match(loading, />Valor nominal</u);
  assert.match(loading, />Vencido hoje</u);
  assert.match(loading, />Valor pago</u);
  assert.match(loading, />Situação</u);
  const empty = renderToStaticMarkup(createElement(InstallmentsTable, { ...base, rows: [] }));
  assert.match(empty, /Nenhum recebível cadastrado/u);
  const overdueEmpty = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, groups: [] }),
  );
  assert.match(overdueEmpty, /Nenhum recebível cadastrado/u);
  const filtered = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, rows: [], filtered: true }),
  );
  assert.match(filtered, /Nenhum resultado encontrado/u);
  const error = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, rows: undefined, error: true }),
  );
  assert.match(error, /Não foi possível carregar os recebíveis/u);
  assert.match(error, /Tentar de novo/u);
});
void test("overdue error takes precedence over previously loaded groups", () => {
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      groups: [overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID)],
      error: true,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(markup, /Não foi possível carregar os recebíveis/u);
  assert.match(markup, /Tentar de novo/u);
  assert.doesNotMatch(markup, /data-slot="overdue-payer-group"/u);
});
void test("overdue groups preserve API identity, order, values and table associations", () => {
  const groups = [
    overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID),
    overdueGroup(PAYER_TWO_ID, "77777777-7777-4777-8777-777777777777"),
  ];
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      groups,
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.equal(countMatches(markup, /data-slot="overdue-payer-group"/gu), groups.length);
  assert.ok(markup.indexOf(PAYER_ONE_ID) < markup.indexOf(PAYER_TWO_ID));
  // A joint order has one installment row, not one charge per beneficiary.
  assert.equal(countMatches(markup, /<tbody[^>]*><tr /gu), groups.length);
  assert.equal(countMatches(markup, /Ana /gu), groups.length);
  assert.equal(countMatches(markup, /João /gu), groups.length);
  // Nominal and received stay separate; the payer summary owns collectible balance.
  assert.equal(countMatches(markup, /R\$\u00A0350,00/gu), groups.length);
  assert.equal(countMatches(markup, /R\$\u00A0100,00/gu), groups.length);
  assert.equal(countMatches(markup, /R\$\u00A0260,00/gu), groups.length);
  assert.doesNotMatch(markup, /Nominal:|Acréscimo:|Recebido:|Saldo:/u);
  // Every cell must reference a real column header in its own named table.
  const tables = [
    ...markup.matchAll(/<table\b[^>]*aria-labelledby="([^"]+)"[^>]*>(.*?)<\/table>/gu),
  ];
  assert.equal(tables.length, groups.length);
  for (const [, headingId, table] of tables) {
    assert.ok(
      [...markup.matchAll(/<h2[^>]*id="([^"]+)"/gu)].some((match) => match[1] === headingId),
    );
    const headers = [...table!.matchAll(/<th\b[^>]*id="([^"]+)"/gu)].map((match) => match[1]);
    const cells = [...table!.matchAll(/<td\b[^>]*headers="([^"]+)"/gu)];
    assert.equal(cells.length, headers.length);
    for (const [, header] of cells) assert.ok(headers.includes(header));
  }
  assert.doesNotMatch(markup, /<(?:button|a)\b|type="checkbox"|aria-expanded=/u);
});
void test("flat rows separate nominal and paid amounts with an accessible discount hint", () => {
  const open = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID).rows[0]!;
  const rows = [
    {
      ...open,
      originalAmountCents: 25_000,
      expectedAmountCents: 28_000,
      paidAmountCents: 0,
      collectibleBalanceCents: 28_000,
      onTimeAmountCents: null,
      status: "UPCOMING" as const,
    },
    {
      ...open,
      installmentId: "88888888-8888-4888-8888-888888888888",
      originalAmountCents: 25_000,
      expectedAmountCents: 23_000,
      paidAmountCents: 23_000,
      collectibleBalanceCents: 0,
      onTimeAmountCents: null,
      status: "PAID" as const,
    },
    {
      ...open,
      installmentId: "99999999-9999-4999-8999-999999999999",
      collectibleBalanceCents: 0,
      onTimeAmountCents: null,
      status: "WAIVED" as const,
    },
  ];
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      rows,
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(markup, /scope="col">Valor nominal<\/th>/u);
  assert.match(markup, /scope="col">Valor pago<\/th>/u);
  assert.match(markup, />R\$\u00A0250,00</u);
  assert.match(markup, />R\$\u00A0230,00</u);
  assert.match(markup, /aria-label="R\$\u00A0230,00\. Desconto aplicado: 8%"/u);
  assert.match(markup, /tabindex="0"/u);
  assert.equal(countMatches(markup, /data-slot="tooltip-trigger"/gu), 1);
  assert.match(markup, />Dispensada<\/span>/u);
  assert.doesNotMatch(markup, /Nominal:|Desconto: R\$|Recebido:|Saldo:|Acréscimo:/u);
});
const showTable = (table: object): string =>
  renderToStaticMarkup(
    createElement(InstallmentsTable, {
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
      ...table,
    }),
  );
void test("an overdue charge says what it is worth today, and the group adds it up", () => {
  const group = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID);
  const [row] = group.rows;
  const today = showTable({
    groups: [{ ...group, owedTodayCents: 27_450, rows: [{ ...row, owedTodayCents: 27_450 }] }],
    situations: ["OVERDUE"],
  });
  assert.equal(countMatches(today, /Vencido hoje/gu), 2);
  assert.equal(countMatches(today, /R\$\u00A0274,50/gu), 2);
  assert.doesNotMatch(today, /Saldo em aberto/u);
  assert.doesNotMatch(showTable({ rows: [row], situations: ["UPCOMING"] }), /Vencido hoje/u);
});
void test("overdue groups contain wide tables while each payer card keeps its own scroll", () => {
  const groups = [
    overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID),
    overdueGroup(PAYER_TWO_ID, "77777777-7777-4777-8777-777777777777"),
  ];
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      groups,
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(
    markup,
    /class="[^"]*w-0[^"]*min-w-full[^"]*overflow-x-hidden[^"]*pr-3[^"]*" data-slot="overdue-payer-groups"/u,
  );
  assert.equal(
    countMatches(markup, /class="[^"]*contain-paint[^"]*" data-payer-id=/gu),
    groups.length,
  );
  assert.equal(countMatches(markup, /class="overflow-x-auto scrollbar-subtle"/gu), groups.length);
  assert.equal(
    countMatches(markup, /class="[^"]*border-border-subtle[^"]*" data-slot="table-row"/gu),
    groups.length * 2,
  );
});
void test("flat table preserves the overdue status and permits wrapping in compact columns", () => {
  const row = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID).rows[0]!;
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      rows: [row],
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(
    markup,
    /data-slot="table-cell"[^>]*><span class="font-numeric whitespace-nowrap tabular-nums">6 de 12<\/span>/u,
  );
  assert.match(markup, /title="Vencida há 14 dias"/u);
  assert.match(markup, /class="[^"]*whitespace-normal[^"]*"[^>]*>Parcial · Vencida<\/span>/u);
  assert.match(markup, /class="[^"]*border-border-subtle[^"]*" data-slot="table-row"/u);
});
void test("flat and grouped rows show distinct origins under visible column headers", () => {
  const group = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID);
  const first = group.rows[0];
  assert.ok(first);
  group.rows.push({
    ...first,
    installmentId: "88888888-8888-4888-8888-888888888888",
    orderId: "99999999-9999-4999-8999-999999999999",
    origin: "ENROLLMENT_FEE",
  });
  group.installmentCount = 2;
  group.collectibleBalanceCents *= 2;
  const base = { error: false, filtered: false, updating: false, onRetry: () => {}, footer: null };
  const flat = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, rows: group.rows }),
  );
  const grouped = renderToStaticMarkup(
    createElement(InstallmentsTable, { ...base, groups: [group] }),
  );
  for (const markup of [flat, grouped]) {
    assert.match(markup, />Origem<\/th>/u);
    assert.match(markup, />Mensalidade(?:<\/span>)?<\/td>/u);
    assert.match(markup, />Taxa de matrícula(?:<\/span>)?<\/td>/u);
    assert.doesNotMatch(markup, /<thead[^>]*sr-only/u);
  }
  assert.equal(countMatches(grouped, /data-slot="overdue-payer-group"/gu), 1);
});
void test("overdue search explains that qualified payer groups remain complete", () => {
  const group = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID);
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      groups: [group],
      error: false,
      filtered: true,
      showOverdueSearchGuidance: true,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(markup, /Exibindo todas as parcelas vencidas dos pagadores encontrados\./u);
  assert.match(markup, /Ana /u);
  assert.match(markup, /João /u);
  assert.equal(countMatches(markup, /data-slot="table-row"/gu), group.rows.length + 1);
});

void test("nominal and partial receipts show no available-discount indicators", () => {
  const row = {
    ...overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID).rows[0]!,
    originalAmountCents: 25_000,
    expectedAmountCents: 25_000,
    paidAmountCents: 10_000,
    collectibleBalanceCents: 15_000,
    onTimeAmountCents: 23_000,
    status: "UPCOMING" as const,
  };
  const markup = renderToStaticMarkup(
    createElement(InstallmentsTable, {
      rows: [row],
      error: false,
      filtered: false,
      updating: false,
      onRetry: () => {},
      footer: null,
    }),
  );
  assert.match(markup, />R\$\u00A0100,00</u);
  assert.match(markup, />Parcial<\/span>/u);
  assert.doesNotMatch(markup, /Desconto aplicado:|Quitação em dia:|data-slot="tooltip-trigger"/u);
  const rowMarkup = markup.match(/<tbody[^>]*>(.*?)<\/tbody>/u)?.[1];
  assert.ok(rowMarkup);
  const cells = [...rowMarkup.matchAll(/<td[^>]*>(.*?)<\/td>/gu)].slice(6, 8);
  assert.equal(cells.length, 2);
  for (const [, cell] of cells) assert.doesNotMatch(cell!, /<(?:div|br|p)\b|class="block/u);
});

void test("on a phone one line keeps the student, the due date, the amount and the status", () => {
  const [row] = overdueGroup(PAYER_ONE_ID, INSTALLMENT_ONE_ID).rows;
  assert.ok(row);
  const columns = installmentColumns({
    today: "2026-09-15",
    situations: [],
    grouped: false,
    compact: true,
  });
  assert.deepEqual(
    columns.map(({ id }) => id),
    ["selection", "beneficiaries", "amount"],
  );
  const text = columns
    .map(({ cell }) =>
      renderToStaticMarkup(
        createElement("div", null, cell({ ...row, owedTodayCents: 26_500 })),
      ).replaceAll(/<[^>]+>/gu, " "),
    )
    .join(" ");
  for (const shown of [/Ana Ribeiro/u, /01\/09\/2026/u, /265,00/u, /vencida/iu, /6 de 12/u])
    assert.match(text, shown);
});
