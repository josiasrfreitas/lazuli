import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FINANCE_INSTALLMENTS_PAGE_SIZE,
  FINANCE_OVERDUE_PAYERS_PAGE_SIZE,
  type FinanceInstallmentRow,
  type FinanceOverduePayerGroup,
} from "@lazuli/validators";
import {
  hasInstallmentFilters,
  normalizeFilters,
  queryInput,
  searchPatch,
  situationPatch,
} from "../../src/features/installments/filters.js";
import {
  effectivePageCorrection,
  sameInstallmentsQueryScope,
  urlParamsForFilterPatch,
} from "../../src/features/installments/logic.js";
import {
  businessDate,
  installmentAmountVm,
  installmentVm,
  overduePayerSummaryVm,
} from "../../src/features/installments/view-model.js";
import { positionedChargeLabel } from "../../src/features/installments/payment/payment-lines.js";
import { paymentReference } from "../../src/features/students/profile/student-payments.js";
import { abbreviatedPersonName } from "../../src/lib/format.js";

const DUE_DATE = "2026-09-01";
const INVALID_URL_DUE_TO = "2026-02-01";
const TODAY = "2026-09-15";
const SEARCH_LIMIT = 80;
const EXCESS_SEARCH_LENGTH = 81;
const blankParams = {
  situations: null,
  origins: null,
  dueFrom: null,
  dueTo: null,
  amountFrom: null,
  amountTo: null,
};

void test("installment results persist only across pagination and refetch of the same view and search", () => {
  const current = { view: "overdue" as const, search: "Ana" };
  assert.equal(sameInstallmentsQueryScope({ ...current }, current), true);
  assert.equal(sameInstallmentsQueryScope({ view: "overdue", search: "Bia" }, current), false);
  assert.equal(sameInstallmentsQueryScope({ view: "all", search: "Ana" }, current), false);
  assert.equal(sameInstallmentsQueryScope({ ...current, dueFrom: DUE_DATE }, current), false);
  assert.equal(sameInstallmentsQueryScope({ ...current, origins: ["MATERIAL"] }, current), false);
  assert.equal(sameInstallmentsQueryScope({ ...current, amountFromCents: 10_000 }, current), false);
  assert.equal(sameInstallmentsQueryScope(undefined, current), false);
});

void test("effective responses correct invalid pages for grouped overdue results", () => {
  assert.equal(
    effectivePageCorrection({ page: 4, pageCount: 2, placeholder: false, fetching: false }),
    2,
  );
  assert.equal(
    effectivePageCorrection({ page: 4, pageCount: 2, placeholder: true, fetching: false }),
    null,
  );
  assert.equal(
    effectivePageCorrection({ page: 4, pageCount: 2, placeholder: false, fetching: true }),
    null,
  );
  assert.equal(
    effectivePageCorrection({ page: 2, pageCount: 2, placeholder: false, fetching: false }),
    null,
  );
});

void test("student display names keep the first name and second-name initial", () => {
  assert.equal(abbreviatedPersonName("Ana Beatriz Rocha"), "Ana B.");
  assert.equal(abbreviatedPersonName("Isadora"), "Isadora");
});

const row: FinanceInstallmentRow = {
  installmentId: "11111111-1111-4111-8111-111111111111",
  orderId: "22222222-2222-4222-8222-222222222222",
  origin: "TUITION",
  sequenceNumber: 6,
  scheduleTotal: 12,
  payer: { id: "33333333-3333-4333-8333-333333333333", name: "Maria" },
  beneficiaries: [],
  dueDate: DUE_DATE,
  originalAmountCents: 35_000,
  expectedAmountCents: 36_000,
  paidAmountCents: 10_000,
  collectibleBalanceCents: 26_000,
  onTimeAmountCents: null,
  status: "OVERDUE",
  overdueDays: 14,
};
void test("shared URLs map every installment view and preserve the page size", () => {
  assert.deepEqual(
    queryInput(
      normalizeFilters(
        { ...blankParams, status: "pagas", search: " Ana " },
        { page: 2, pageSize: 25 },
      ),
    ),
    {
      view: "grouped",
      search: "Ana",
      page: 2,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
      statuses: ["PAID"],
    },
  );
  assert.deepEqual(
    queryInput(
      normalizeFilters(
        { ...blankParams, status: "vencidas", search: " Ana " },
        { page: 2, pageSize: 50 },
      ),
    ),
    {
      view: "overdue",
      search: "Ana",
      page: 2,
      pageSize: FINANCE_OVERDUE_PAYERS_PAGE_SIZE,
    },
  );
});
void test("unknown installment view falls back to all and search stays within its limit", () => {
  assert.deepEqual(
    queryInput(
      normalizeFilters(
        { ...blankParams, status: "unknown", search: null },
        { page: 1, pageSize: 25 },
      ),
    ),
    {
      view: "all",
      search: "",
      page: 1,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
    },
  );
  assert.equal(
    normalizeFilters(
      { ...blankParams, status: null, search: "a".repeat(EXCESS_SEARCH_LENGTH) },
      { page: 1, pageSize: 25 },
    ).search.length,
    SEARCH_LIMIT,
  );
});
void test("search and situation selections map to URL patches", () => {
  assert.deepEqual(searchPatch("Ana"), { search: "Ana" });
  assert.deepEqual(searchPatch(""), { search: null });
  assert.deepEqual(situationPatch([]), { status: null, situations: null });
  assert.deepEqual(situationPatch(["OVERDUE"]), { status: "vencidas", situations: null });
  assert.deepEqual(situationPatch(["PAID"]), { status: null, situations: "PAID" });
  assert.deepEqual(situationPatch(["OVERDUE", "PAID"]), {
    status: null,
    situations: "OVERDUE,PAID",
  });
  assert.deepEqual(urlParamsForFilterPatch(situationPatch(["OVERDUE"])), {
    status: "vencidas",
    situacoes: null,
  });
  assert.deepEqual(urlParamsForFilterPatch(situationPatch([])), {
    status: null,
    situacoes: null,
  });
});
void test("Vencida alone opens the grouped view; clearing it returns to all", () => {
  const overdue = normalizeFilters(
    { ...blankParams, search: null, ...situationPatch(["OVERDUE"]) },
    { page: 1, pageSize: 25 },
  );
  const all = normalizeFilters(
    { ...blankParams, search: null, ...situationPatch([]) },
    { page: 1, pageSize: 25 },
  );

  assert.equal(queryInput(overdue).view, "overdue");
  assert.equal(queryInput(all).view, "all");
});
void test("combined installment filters map to the validated query and ignore incompatible view statuses", () => {
  const params = {
    ...blankParams,
    status: null,
    search: "Ana",
    situations: "PAID,OVERDUE",
    origins: "MATERIAL,UNKNOWN,MATERIAL",
    dueFrom: DUE_DATE,
    dueTo: "2026-09-30",
    amountFrom: "100.25",
    amountTo: "350",
  };
  assert.deepEqual(queryInput(normalizeFilters(params, { page: 1, pageSize: 25 })), {
    view: "grouped",
    page: 1,
    pageSize: 25,
    search: "Ana",
    statuses: ["PAID", "OVERDUE"],
    origins: ["MATERIAL"],
    dueFrom: DUE_DATE,
    dueTo: "2026-09-30",
    amountFromCents: 10_025,
    amountToCents: 35_000,
  });
  assert.equal(
    queryInput(normalizeFilters({ ...params, status: "vencidas" }, { page: 1, pageSize: 25 }))
      .statuses,
    undefined,
  );
});
void test("origin selection survives URL patches and rejects unknown values", () => {
  assert.deepEqual(urlParamsForFilterPatch({ origins: "TUITION,MATERIAL" }), {
    origens: "TUITION,MATERIAL",
  });
  assert.deepEqual(
    normalizeFilters(
      { ...blankParams, status: null, search: null, origins: "UNKNOWN" },
      { page: 1, pageSize: 25 },
    ).origins,
    [],
  );
});
void test("invalid shared URL ranges do not show or apply misleading filters", () => {
  const filters = normalizeFilters(
    {
      ...blankParams,
      status: null,
      search: null,
      dueFrom: "2026-02-30",
      dueTo: INVALID_URL_DUE_TO,
      amountFrom: "200",
      amountTo: "100",
    },
    { page: 1, pageSize: 25 },
  );
  assert.deepEqual(
    {
      dueFrom: filters.dueFrom,
      dueTo: filters.dueTo,
      amountFrom: filters.amountFrom,
      amountTo: filters.amountTo,
    },
    { dueFrom: "", dueTo: INVALID_URL_DUE_TO, amountFrom: "", amountTo: "" },
  );
  assert.deepEqual(queryInput(filters), {
    view: "all",
    page: 1,
    pageSize: 25,
    search: "",
    dueTo: INVALID_URL_DUE_TO,
  });
});
void test("financial presentation keeps status and due date separate from the amount", () => {
  const vm = installmentVm(row, TODAY);
  assert.deepEqual(vm, {
    sequence: "6 de 12",
    origin: "Mensalidade",
    dueDate: "01/09/2026",
    badge: {
      label: "Parcial · Vencida",
      variant: "destructive",
      description: "Vencida há 14 dias",
    },
  });
  assert.deepEqual(installmentVm({ ...row, overdueDays: 1 }, TODAY).badge, {
    label: "Parcial · Vencida",
    description: "Vencida há 1 dia",
    variant: "destructive",
  });
  assert.deepEqual(installmentVm({ ...row, paidAmountCents: 0, overdueDays: 20 }, TODAY).badge, {
    label: "Vencida · 20d",
    description: "Vencida há 20 dias",
    variant: "destructive",
  });
});

void test("amount columns show nominal and receipts with only applied discounts", () => {
  const contract = {
    ...row,
    originalAmountCents: 25_000,
    expectedAmountCents: 25_000,
    paidAmountCents: 0,
    collectibleBalanceCents: 25_000,
    onTimeAmountCents: 23_000,
    status: "UPCOMING" as const,
  };
  assert.deepEqual(installmentAmountVm(contract), {
    nominal: "R$\u00A0250,00",
    paid: "—",
    discount: null,
  });
  assert.deepEqual(installmentAmountVm({ ...contract, paidAmountCents: 10_000 }), {
    nominal: "R$\u00A0250,00",
    paid: "R$\u00A0100,00",
    discount: null,
  });
  assert.deepEqual(
    installmentAmountVm({
      ...contract,
      expectedAmountCents: 23_000,
      paidAmountCents: 23_000,
      collectibleBalanceCents: 0,
      onTimeAmountCents: null,
      status: "PAID",
    }),
    {
      nominal: "R$\u00A0250,00",
      paid: "R$\u00A0230,00",
      discount: "Desconto aplicado: 8%",
    },
  );
  assert.deepEqual(
    installmentAmountVm({ ...contract, status: "WAIVED", onTimeAmountCents: null }),
    { nominal: "R$\u00A0250,00", paid: "—", discount: null },
  );
  assert.deepEqual(installmentAmountVm(row), {
    nominal: "R$\u00A0350,00",
    paid: "R$\u00A0100,00",
    discount: null,
  });
});

void test("partial payments stay visible in open and overdue status without overriding settlement", () => {
  assert.deepEqual(installmentVm({ ...row, status: "UPCOMING" }, TODAY).badge, {
    label: "Parcial",
    variant: "warning",
  });
  assert.deepEqual(installmentVm(row, TODAY).badge, {
    label: "Parcial · Vencida",
    description: "Vencida há 14 dias",
    variant: "destructive",
  });
  assert.deepEqual(
    installmentVm({ ...row, status: "PAID", collectibleBalanceCents: 0 }, TODAY).badge,
    {
      label: "Paga",
      variant: "success",
    },
  );
});

void test("origin labels preserve every historical order kind", () => {
  const labels = {
    TUITION: "Mensalidade",
    ENROLLMENT_FEE: "Taxa de matrícula",
    MATERIAL: "Material",
    OTHER: "Outro",
  } as const;
  for (const [origin, label] of Object.entries(labels)) {
    assert.equal(
      installmentVm({ ...row, origin: origin as FinanceInstallmentRow["origin"] }, TODAY).origin,
      label,
    );
  }
});

void test("a described charge is known by its description everywhere it is named", () => {
  const other = { ...row, origin: "OTHER" as const, description: "Prova internacional" };
  assert.equal(installmentVm(other, TODAY).origin, "Prova internacional");
  assert.equal(
    installmentVm({ ...row, origin: "TUITION", description: "Aula extra" }, TODAY).origin,
    "Mensalidade · Aula extra",
  );
  const single = { ...other, sequenceNumber: 1, scheduleTotal: 1 };
  assert.equal(positionedChargeLabel(single), "Prova internacional");
  assert.equal(positionedChargeLabel({ ...single, scheduleTotal: 3 }), "Prova internacional · 1/3");
  assert.equal(positionedChargeLabel({ ...single, description: null }), "Outro");
  const paid = (
    kind: FinanceInstallmentRow["origin"],
    values: { sequenceNumber: number; description: string | null },
  ): Parameters<typeof paymentReference>[0]["installments"][number] => ({ kind, ...values });
  assert.equal(
    paymentReference({
      installments: [
        paid("TUITION", { sequenceNumber: 2, description: null }),
        paid("OTHER", { sequenceNumber: 1, description: "Prova internacional" }),
        paid("OTHER", { sequenceNumber: 2, description: "Prova internacional" }),
      ],
    }),
    "Parcela 2 · Prova internacional",
  );
});
void test("overdue payer summary uses the API collectible total instead of summing original amounts", () => {
  const group: FinanceOverduePayerGroup = {
    payer: row.payer,
    installmentCount: 3,
    collectibleBalanceCents: 26_000,
    maxOverdueDays: 45,
    beneficiaries: [
      { studentId: "44444444-4444-4444-8444-444444444444", fullName: "Ana Souza" },
      { studentId: "55555555-5555-4555-8555-555555555555", fullName: "João Souza" },
    ],
    rows: [
      { ...row, status: "OVERDUE" },
      { ...row, installmentId: "66666666-6666-4666-8666-666666666666", status: "OVERDUE" },
      {
        ...row,
        installmentId: "77777777-7777-4777-8777-777777777777",
        orderId: "88888888-8888-4888-8888-888888888888",
        status: "OVERDUE",
      },
    ],
  };
  assert.equal(overduePayerSummaryVm(group).balance, "R$\u00A0260,00");
});
void test("civil dates and due-today warnings respect Sao Paulo and settled status precedence", () => {
  assert.equal(businessDate(new Date("2026-09-02T02:59:59Z")), DUE_DATE);
  assert.equal(businessDate(new Date("2026-09-02T03:00:00Z")), "2026-09-02");
  for (const status of ["DUE_THIS_MONTH", "UPCOMING"] as const) {
    assert.deepEqual(installmentVm({ ...row, status, paidAmountCents: 0 }, DUE_DATE).badge, {
      label: "Vence hoje",
      variant: "warning",
    });
    assert.deepEqual(installmentVm({ ...row, status, paidAmountCents: 0 }, "2026-08-31").badge, {
      label: "A vencer",
      variant: "neutral",
    });
  }
  assert.deepEqual(installmentVm({ ...row, status: "PAID" }, row.dueDate).badge, {
    label: "Paga",
    variant: "success",
  });
  assert.deepEqual(installmentVm({ ...row, status: "WAIVED" }, row.dueDate).badge, {
    label: "Dispensada",
    variant: "neutral",
  });
});

void test("one payer is filtered by identity, kept in the address and cleared alone", () => {
  const payerId = "66666666-6666-4666-8666-666666666666";
  const filters = normalizeFilters(
    { ...blankParams, status: "vencidas", search: null, payerId },
    { page: 1, pageSize: 25 },
  );
  assert.equal(hasInstallmentFilters(filters), true);
  assert.equal(queryInput(filters).payerId, payerId);
  assert.deepEqual(urlParamsForFilterPatch({ payerId: null }), { pagador: null });
});
