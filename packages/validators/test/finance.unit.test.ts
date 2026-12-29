import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FINANCE_INSTALLMENTS_PAGE_SIZE,
  contractEnrollmentFeeInputSchema,
  dueDaySchema,
  financeAddInstallmentAdjustmentInputSchema,
  financeBatchReconcileInputSchema,
  financeCreateOrderInputSchema,
  financeCancelMaterialOrderInputSchema,
  financeInstallmentsInputSchema,
  financeInstallmentsOutputSchema,
  financeRegisterPaymentInputSchema,
  financeUpdateOrderInputSchema,
  financeWaiveInstallmentInputSchema,
  installmentAdjustmentTypeSchema,
  orderKindSchema,
  payerCreateProcedureInputSchema,
  paymentMethodSchema,
} from "../src/finance.js";

const PAYER_ID = "11111111-1111-4111-8111-111111111111";
const STUDENT_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const INSTALLMENT_ID = "44444444-4444-4444-8444-444444444444";
const ARTIFACT_ID = "55555555-5555-4555-8555-555555555555";
const START_DATE = "2026-02-01";
const DUE_DAY_FIFTH = 5;
const DUE_DAY_TENTH = 10;
const DUE_DAY_FIFTEENTH = 15;
const DUE_DAY_TWENTIETH = 20;
const DUE_DAY_TWENTY_FIFTH = 25;
const INVALID_DUE_DAY = 30;
const DISCOUNT_ADJUSTMENT_CENTS = -500;
const OVERLONG_INSTALLMENT_SEARCH_LENGTH = 81;
const LEAP_DAY = "2024-02-29";

const SEEN = {
  kind: "TUITION",
  beneficiaryStudentId: STUDENT_ID,
  principalAmountCents: 1000,
  installmentCount: 1,
  firstDueDate: START_DATE,
  description: null,
};
const ORDER_FIELDS = {
  kind: "TUITION",
  beneficiaryStudentIds: [STUDENT_ID],
  principalAmountCents: 120_000,
  installmentCount: 3,
  startDate: START_DATE,
  dueDay: DUE_DAY_TENTH,
  signedOrderArtifactId: ARTIFACT_ID,
};

for (const beneficiaryStudentIds of [[], [STUDENT_ID, ORDER_ID]]) {
  void it(`requires exactly one beneficiary when creating or editing an order (${beneficiaryStudentIds.length})`, () => {
    const create = financeCreateOrderInputSchema.safeParse({
      commandId: ARTIFACT_ID,
      ...ORDER_FIELDS,
      payer: { mode: "existing", payerId: PAYER_ID },
      beneficiaryStudentIds,
    });
    const update = financeUpdateOrderInputSchema.safeParse({
      ...ORDER_FIELDS,
      orderId: ORDER_ID,
      seen: SEEN,
      beneficiaryStudentIds,
    });
    assert.equal(create.success, false);
    assert.equal(update.success, false);
    assert.deepEqual(
      create.error?.issues.map((issue) => issue.path),
      [["beneficiaryStudentIds"]],
    );
    assert.deepEqual(
      update.error?.issues.map((issue) => issue.path),
      [["beneficiaryStudentIds"]],
    );
  });
}

function paths(value: Record<string, string | number | object | undefined>): string[] {
  const result = financeCreateOrderInputSchema.safeParse(value);
  return result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
}

void describe("flexible charge input", () => {
  const charge = {
    commandId: ARTIFACT_ID,
    kind: "OTHER",
    beneficiaryStudentIds: [STUDENT_ID],
    principalAmountCents: 9900,
    firstDueDate: "2025-11-17",
  };
  const payer = { mode: "existing", payerId: PAYER_ID };

  void it("accepts any past day in one installment, with a payer or with a contract", () => {
    const loose = financeCreateOrderInputSchema.parse({ ...charge, payer });
    assert.equal(loose.firstDueDate, "2025-11-17");
    assert.equal(loose.installmentCount, 1);
    const linked = { ...charge, contractId: ORDER_ID, commandId: ARTIFACT_ID };
    assert.deepEqual(paths(linked), []);
  });

  void it("takes the payer from the contract and needs exactly one of them", () => {
    assert.deepEqual(paths(charge), ["payer"]);
    assert.deepEqual(paths({ ...charge, payer, contractId: ORDER_ID, commandId: ARTIFACT_ID }), [
      "payer",
    ]);
  });

  void it("always needs a command and sends contract books to the sale", () => {
    for (const parties of [{ contractId: ORDER_ID }, { payer }])
      assert.deepEqual(paths({ ...charge, ...parties, commandId: undefined }), ["commandId"]);
    assert.deepEqual(
      paths({ ...charge, kind: "MATERIAL", contractId: ORDER_ID, commandId: ARTIFACT_ID }),
      ["kind"],
    );
    assert.deepEqual(paths({ ...charge, kind: "MATERIAL", payer }), []);
  });

  void it("takes any number of installments", () => {
    assert.deepEqual(
      paths({ ...charge, payer, principalAmountCents: 12_100, installmentCount: 121 }),
      [],
    );
  });

  void it("needs one schedule form and at least one cent in each installment", () => {
    assert.deepEqual(paths({ ...charge, payer, startDate: START_DATE, dueDay: 10 }), [
      "firstDueDate",
    ]);
    assert.deepEqual(paths({ ...charge, payer, firstDueDate: undefined }), ["firstDueDate"]);
    assert.deepEqual(paths({ ...charge, payer, principalAmountCents: 2, installmentCount: 3 }), [
      "installmentCount",
    ]);
    assert.deepEqual(paths({ ...charge, payer, principalAmountCents: 2_147_483_648 }), [
      "principalAmountCents",
    ]);
  });
});

void describe("contract enrollment fee input", () => {
  const command = { commandId: ARTIFACT_ID, contractId: ORDER_ID };
  void it("sets an amount and any date, and asks why a fee is removed", () => {
    const fee = { amountCents: 12_500, dueDate: "2025-01-31" };
    assert.deepEqual(
      contractEnrollmentFeeInputSchema.parse({ ...command, fee, seen: null }).fee,
      fee,
    );
    const removal = { ...command, fee: null, seen: null };
    assert.equal(contractEnrollmentFeeInputSchema.safeParse(removal).success, false);
    assert.equal(
      contractEnrollmentFeeInputSchema.safeParse({ ...removal, reason: "Isenção acordada" })
        .success,
      true,
    );
    assert.equal(
      contractEnrollmentFeeInputSchema.safeParse({
        ...command,
        seen: null,
        fee: { ...fee, amountCents: 0 },
      }).success,
      false,
    );
  });
});

void describe("finance enum input", () => {
  void it("accepts only the school due-day options", () => {
    assert.equal(dueDaySchema.safeParse(DUE_DAY_FIFTH).success, true);
    assert.equal(dueDaySchema.safeParse(DUE_DAY_TENTH).success, true);
    assert.equal(dueDaySchema.safeParse(DUE_DAY_FIFTEENTH).success, true);
    assert.equal(dueDaySchema.safeParse(DUE_DAY_TWENTIETH).success, true);
    assert.equal(dueDaySchema.safeParse(DUE_DAY_TWENTY_FIFTH).success, true);
    assert.equal(dueDaySchema.safeParse(INVALID_DUE_DAY).success, false);
  });

  void it("keeps every order kind, payment method, and adjustment type literal available", () => {
    assert.equal(orderKindSchema.safeParse("TUITION").success, true);
    assert.equal(orderKindSchema.safeParse("ENROLLMENT_FEE").success, true);
    assert.equal(orderKindSchema.safeParse("MATERIAL").success, true);
    assert.equal(orderKindSchema.safeParse("OTHER").success, true);
    assert.equal(orderKindSchema.safeParse("CONTRACT").success, false);
    assert.equal(orderKindSchema.safeParse("SERVICE").success, false);
    assert.equal(paymentMethodSchema.safeParse("PIX").success, true);
    assert.equal(paymentMethodSchema.safeParse("CASH").success, true);
    assert.equal(paymentMethodSchema.safeParse("TRANSFER").success, true);
    assert.equal(paymentMethodSchema.safeParse("CARD").success, true);
    assert.equal(paymentMethodSchema.safeParse("CHEQUE").success, true);
    assert.equal(paymentMethodSchema.safeParse("BOLETO").success, true);
    assert.equal(paymentMethodSchema.safeParse("OTHER").success, true);
    assert.equal(paymentMethodSchema.safeParse("DEBIT").success, true);
    assert.equal(paymentMethodSchema.safeParse("RECURRING_CREDIT").success, true);
    assert.equal(paymentMethodSchema.safeParse("").success, false);
    assert.equal(paymentMethodSchema.safeParse("invalid code").success, false);
    assert.equal(installmentAdjustmentTypeSchema.safeParse("INTEREST").success, true);
    assert.equal(installmentAdjustmentTypeSchema.safeParse("LATE_FEE").success, true);
    assert.equal(installmentAdjustmentTypeSchema.safeParse("DISCOUNT").success, true);
    assert.equal(installmentAdjustmentTypeSchema.safeParse("CORRECTION").success, false);
  });
});

void it("rejects the obsolete contract kind in the existing create and update routes", () => {
  assert.equal(
    financeCreateOrderInputSchema.safeParse({
      commandId: ARTIFACT_ID,
      ...ORDER_FIELDS,
      kind: "CONTRACT",
      payer: { mode: "existing", payerId: PAYER_ID },
    }).success,
    false,
  );
  assert.equal(
    financeUpdateOrderInputSchema.safeParse({
      ...ORDER_FIELDS,
      kind: "CONTRACT",
      orderId: ORDER_ID,
    }).success,
    false,
  );
});

void describe("finance order input", () => {
  void it("accepts existing and inline payer modes for order creation", () => {
    const existing = financeCreateOrderInputSchema.parse({
      commandId: ARTIFACT_ID,
      ...ORDER_FIELDS,
      payer: { mode: "existing", payerId: PAYER_ID },
    });
    const inline = financeCreateOrderInputSchema.parse({
      commandId: ARTIFACT_ID,
      ...ORDER_FIELDS,
      payer: {
        mode: "create",
        name: " Responsavel ",
        documentType: "RG",
        documentNumber: "1234567",
        phone: "82999990000",
      },
      signedOrderArtifactId: undefined,
    });

    assert.equal(existing.payer?.mode, "existing");
    assert.equal(existing.startDate?.toISOString(), "2026-02-01T00:00:00.000Z");
    assert.deepEqual(inline.payer, {
      mode: "create",
      name: "Responsavel",
      documentType: "RG",
      documentNumber: "1234567",
      phone: "82999990000",
    });
  });

  void it("rejects commercial order fields that cannot generate installments", () => {
    assert.equal(
      financeCreateOrderInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        ...ORDER_FIELDS,
        payer: { mode: "existing", payerId: PAYER_ID },
        beneficiaryStudentIds: [],
      }).success,
      false,
    );
    assert.equal(
      financeCreateOrderInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        ...ORDER_FIELDS,
        payer: { mode: "existing", payerId: PAYER_ID },
        principalAmountCents: 0,
      }).success,
      false,
    );
    assert.equal(
      financeCreateOrderInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        ...ORDER_FIELDS,
        payer: { mode: "existing", payerId: PAYER_ID },
        installmentCount: 0,
      }).success,
      false,
    );
  });
});

void describe("finance payer input", () => {
  void it("validates direct payer creation text fields", () => {
    const parsed = payerCreateProcedureInputSchema.parse({
      name: " Maria Silva ",
      documentType: "RG",
      documentNumber: " 1234567 ",
      phone: " 82999990000 ",
      email: undefined,
    });

    assert.equal(parsed.name, "Maria Silva");
    assert.equal(parsed.documentNumber, "1234567");
    assert.equal(parsed.phone, "82999990000");
    assert.equal(payerCreateProcedureInputSchema.safeParse({ name: "   " }).success, false);
  });

  void it("requires a typed CPF or RG and at least one contact for every new payer", () => {
    const valid = { name: "Maria Silva", documentType: "RG", documentNumber: "1234567" };
    assert.equal(
      payerCreateProcedureInputSchema.safeParse({ ...valid, email: "maria@example.com" }).success,
      true,
    );
    for (const input of [
      { name: "Maria Silva", phone: "82999990000" },
      { name: "Maria Silva", documentNumber: "1234567", phone: "82999990000" },
      { ...valid },
    ]) {
      assert.equal(payerCreateProcedureInputSchema.safeParse(input).success, false);
      assert.equal(
        financeCreateOrderInputSchema.safeParse({
          commandId: ARTIFACT_ID,
          ...ORDER_FIELDS,
          payer: { mode: "create", ...input },
        }).success,
        false,
      );
    }
  });

  void it("validates update-order identifiers separately from commercial fields", () => {
    const parsed = financeUpdateOrderInputSchema.parse({
      ...ORDER_FIELDS,
      orderId: ORDER_ID,
      seen: SEEN,
    });

    assert.equal(parsed.orderId, ORDER_ID);
    assert.equal(
      financeUpdateOrderInputSchema.safeParse({
        ...ORDER_FIELDS,
        orderId: "not-a-uuid",
      }).success,
      false,
    );
  });
});

const reason = (text: string): string | undefined => {
  const command = { orderId: ORDER_ID, commandId: ARTIFACT_ID, reason: text };
  return financeCancelMaterialOrderInputSchema.safeParse(command).data?.reason;
};

void it("keeps the name of a charge visible, in one line and storable", () => {
  const name = (description: string): string | undefined => {
    const parsed = financeCreateOrderInputSchema.safeParse({
      commandId: ARTIFACT_ID,
      ...ORDER_FIELDS,
      kind: "OTHER",
      payer: { mode: "existing", payerId: PAYER_ID },
      description,
    });
    return parsed.success ? parsed.data.description : undefined;
  };
  assert.equal(name(" Segunda via\r\n do livro\n"), "Segunda via do livro");
  assert.equal(name("Prova\u0000 extra"), undefined);
  for (const invisible of ["\u200B", " \u2060\uFEFF ", "\u3164", "\u2800", "\n"])
    assert.equal(name(invisible), undefined);

  assert.equal(reason("Lançada\r\nem dobro"), "Lançada\nem dobro");
  assert.equal(reason("Lançada\u0000"), undefined);
  assert.equal(reason("\u200B\u200B\u200B"), undefined);
});

void describe("finance payment registration input", () => {
  void it("requires payment allocations and accepts zero-value corrections", () => {
    const parsed = financeRegisterPaymentInputSchema.parse({
      commandId: ARTIFACT_ID,
      payerId: PAYER_ID,
      date: START_DATE,
      amountCents: 0,
      method: "PIX",
      note: " Caixa ",
      externalReference: null,
      allocations: [{ installmentId: INSTALLMENT_ID, amountCents: 0 }],
    });

    assert.equal(parsed.note, "Caixa");
    assert.equal(parsed.allocations[0]?.amountCents, 0);
    assert.equal(
      financeRegisterPaymentInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        payerId: PAYER_ID,
        date: START_DATE,
        amountCents: -1,
        method: "PIX",
        allocations: [{ installmentId: INSTALLMENT_ID, amountCents: 0 }],
      }).success,
      false,
    );
    assert.equal(
      financeRegisterPaymentInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        payerId: PAYER_ID,
        date: START_DATE,
        amountCents: 0,
        method: "PIX",
        allocations: [],
      }).success,
      false,
    );
  });
});

void it("refuses a receipt without the command that identifies it", () => {
  const receipt = {
    payerId: PAYER_ID,
    date: START_DATE,
    amountCents: 100,
    method: "PIX",
    allocations: [{ installmentId: INSTALLMENT_ID, amountCents: 100 }],
  };
  const batch = { date: START_DATE, method: "PIX", installmentIds: [INSTALLMENT_ID] };
  for (const result of [
    financeRegisterPaymentInputSchema.safeParse(receipt),
    financeBatchReconcileInputSchema.safeParse(batch),
  ])
    assert.deepEqual(
      result.error?.issues.map((issue) => issue.path),
      [["commandId"]],
    );
});

void describe("finance batch reconciliation input", () => {
  void it("accepts one batch reconcile installment and rejects an empty selection", () => {
    const parsed = financeBatchReconcileInputSchema.parse({
      commandId: ARTIFACT_ID,
      date: START_DATE,
      method: "CASH",
      externalReference: undefined,
      installmentIds: [INSTALLMENT_ID],
    });

    assert.equal(parsed.method, "CASH");
    assert.equal(
      financeBatchReconcileInputSchema.safeParse({
        commandId: ARTIFACT_ID,
        date: START_DATE,
        method: "CASH",
        installmentIds: [],
      }).success,
      false,
    );
  });
});

void describe("finance adjustment input", () => {
  void it("keeps adjustment sign rules in the service layer while validating required text", () => {
    const waiver = financeWaiveInstallmentInputSchema.parse({
      installmentId: INSTALLMENT_ID,
      reason: " Bolsa ",
    });
    const adjustment = financeAddInstallmentAdjustmentInputSchema.parse({
      installmentId: INSTALLMENT_ID,
      type: "DISCOUNT",
      amountCents: DISCOUNT_ADJUSTMENT_CENTS,
      reason: null,
    });

    assert.equal(waiver.reason, "Bolsa");
    assert.equal(adjustment.amountCents, DISCOUNT_ADJUSTMENT_CENTS);
    assert.equal(
      financeAddInstallmentAdjustmentInputSchema.safeParse({
        installmentId: INSTALLMENT_ID,
        type: "INTEREST",
        amountCents: 1.5,
      }).success,
      false,
    );
    assert.equal(
      financeWaiveInstallmentInputSchema.safeParse({
        installmentId: INSTALLMENT_ID,
        reason: "   ",
      }).success,
      false,
    );
  });
});

void it("validates situation and inclusive date and amount ranges", () => {
  const valid = financeInstallmentsInputSchema.parse({
    statuses: ["PAID", "OVERDUE"],
    dueFrom: LEAP_DAY,
    dueTo: LEAP_DAY,
    amountFromCents: 0,
    amountToCents: 0,
  });
  assert.deepEqual(valid.statuses, ["PAID", "OVERDUE"]);
  assert.equal(valid.dueTo, LEAP_DAY);
  assert.equal(valid.amountToCents, 0);
  assert.equal(financeInstallmentsInputSchema.safeParse({ statuses: ["INVALID"] }).success, false);
  assert.equal(financeInstallmentsInputSchema.safeParse({ dueFrom: "2024-02-30" }).success, false);
  assert.equal(
    financeInstallmentsInputSchema.safeParse({ dueFrom: "2024-03-01", dueTo: LEAP_DAY }).success,
    false,
  );
  assert.equal(
    financeInstallmentsInputSchema.safeParse({ amountFromCents: 1, amountToCents: 0 }).success,
    false,
  );
  assert.equal(financeInstallmentsInputSchema.safeParse({ amountFromCents: -1 }).success, false);
});

void describe("finance installments contract", () => {
  void it("defaults the view and page while trimming an empty search", () => {
    const parsed = financeInstallmentsInputSchema.parse({ search: "   " });

    assert.deepEqual(parsed, {
      view: "all",
      page: 1,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
      search: "",
    });
  });

  void it("rejects unsupported views, pages, long searches, and unknown fields", () => {
    assert.equal(financeInstallmentsInputSchema.safeParse({ view: "unknown" }).success, false);
    assert.equal(financeInstallmentsInputSchema.safeParse({ page: 0 }).success, false);
    assert.equal(financeInstallmentsInputSchema.safeParse({ pageSize: 99 }).success, false);
    assert.equal(
      financeInstallmentsInputSchema.safeParse({
        search: "x".repeat(OVERLONG_INSTALLMENT_SEARCH_LENGTH),
      }).success,
      false,
    );
    assert.equal(financeInstallmentsInputSchema.safeParse({ extra: true }).success, false);
  });

  void it("validates the response by its selected view", () => {
    const baseResponse = {
      rows: [],
      page: 2,
      pageSize: FINANCE_INSTALLMENTS_PAGE_SIZE,
      total: 0,
      pageCount: 0,
      counts: { all: 3, paid: 1, overdue: 2 },
    };

    assert.equal(
      financeInstallmentsOutputSchema.safeParse({ view: "paid", ...baseResponse }).success,
      true,
    );
    assert.equal(
      financeInstallmentsOutputSchema.safeParse({ view: "overdue", ...baseResponse }).success,
      false,
    );
  });
});
