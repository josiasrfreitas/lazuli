import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  contractBookDueDates,
  contractPartySearchInputSchema,
  createMonthlyContractInputSchema,
  listContractsInputSchema,
} from "../src/contracts.js";
import { payerCreateInputSchema } from "../src/finance.js";

const VALID_INPUT = {
  commandId: "00000000-0000-4000-8000-000000000001",
  material: {
    stageIds: ["00000000-0000-4000-8000-000000000004"],
    category: "ADULT",
    payment: "CASH",
    installmentCount: 1,
    quoteVersion: "a".repeat(64),
    expectedTotalCents: 73440,
  },
  studentId: "00000000-0000-4000-8000-000000000002",
  payerId: "00000000-0000-4000-8000-000000000003",
  agreedOn: "2026-03-15",
  startsOn: "2026-03-15",
  durationMonths: 12,
  firstDueDate: "2026-03-31",
  monthlyAmountCents: 25_000,
  punctualityDiscountPct: 20,
};
const MAX_DURATION_MONTHS = 120;
const MAX_MONTHLY_AMOUNT_CENTS = 1_000_000_000;
const FOUR_DECIMAL_DISCOUNT_PCT = 20.0001;
const TOO_LONG_QUERY_LENGTH = 81;
const TOO_LONG_QUERY = "a".repeat(TOO_LONG_QUERY_LENGTH);

void describe("monthly contract input", () => {
  void it("accepts an optional enrollment fee with its own due date on new contracts and renewals", () => {
    const fee = { enrollmentFeeCents: 12_500, enrollmentFeeDueDate: "2026-02-07" };
    for (const origin of [{}, { renewedFromId: VALID_INPUT.commandId }]) {
      const parsed = createMonthlyContractInputSchema.parse({ ...VALID_INPUT, ...origin, ...fee });
      assert.equal(parsed.enrollmentFeeCents, 12_500);
      assert.equal(parsed.enrollmentFeeDueDate, "2026-02-07");
    }
    assert.equal(createMonthlyContractInputSchema.parse(VALID_INPUT).enrollmentFeeCents, undefined);
  });
  void it("does not require material on a new contract", () => {
    const { material: _material, ...withoutMaterial } = VALID_INPUT;
    assert.equal(createMonthlyContractInputSchema.safeParse(withoutMaterial).success, true);
  });
  void it("accepts civil dates, the full duration and price limits, and four decimal places", () => {
    const parsed = createMonthlyContractInputSchema.parse({
      ...VALID_INPUT,
      durationMonths: MAX_DURATION_MONTHS,
      monthlyAmountCents: 17_895_697,
      punctualityDiscountPct: FOUR_DECIMAL_DISCOUNT_PCT,
    });
    assert.equal(parsed.firstDueDate, "2026-03-31");
    assert.equal(parsed.durationMonths, MAX_DURATION_MONTHS);
    assert.equal(parsed.monthlyAmountCents, 17_895_697);
    assert.equal(parsed.punctualityDiscountPct, FOUR_DECIMAL_DISCOUNT_PCT);
    assert.equal(
      createMonthlyContractInputSchema.parse({
        ...VALID_INPUT,
        durationMonths: 1,
        monthlyAmountCents: MAX_MONTHLY_AMOUNT_CENTS,
      }).monthlyAmountCents,
      MAX_MONTHLY_AMOUNT_CENTS,
    );
  });

  void it("accepts the largest persistible product and rejects the first overflowing product", () => {
    assert.equal(
      createMonthlyContractInputSchema.parse({
        ...VALID_INPUT,
        durationMonths: 3,
        installmentCount: 1,
        monthlyAmountCents: 715_827_882,
      }).monthlyAmountCents,
      715_827_882,
    );
    const overflowing = createMonthlyContractInputSchema.safeParse({
      ...VALID_INPUT,
      durationMonths: 4,
      installmentCount: 1,
      monthlyAmountCents: 536_870_912,
    });
    assert.equal(overflowing.success, false);
    assert.deepEqual(
      overflowing.error?.issues.map((issue) => issue.path.join(".")),
      ["monthlyAmountCents"],
    );
    assert.match(overflowing.error?.issues[0]?.message ?? "", /total do contrato/);
  });

  for (const [label, change] of [
    ["missing payer", { payerId: "invalid" }],
    ["invalid date", { startsOn: "2026-02-30" }],
    ["zero months", { durationMonths: 0 }],
    ["more than 120 months", { durationMonths: 121 }],
    ["zero monthly price", { monthlyAmountCents: 0 }],
    ["price above limit", { monthlyAmountCents: 1_000_000_001 }],
    ["negative discount", { punctualityDiscountPct: -1 }],
    ["discount above 100", { punctualityDiscountPct: 100.0001 }],
    ["fifth decimal place", { punctualityDiscountPct: Number("20.00001") }],
    ["non-finite discount", { punctualityDiscountPct: Number.POSITIVE_INFINITY }],
    ["unknown field", { extra: true }],
  ] as const) {
    void it(`rejects ${label}`, () => {
      assert.equal(
        createMonthlyContractInputSchema.safeParse({ ...VALID_INPUT, ...change }).success,
        false,
      );
    });
  }
});

void describe("contract search input", () => {
  void it("accepts party, term and financial situation filters and rejects malformed values", () => {
    const filters = {
      payerId: VALID_INPUT.payerId,
      studentId: VALID_INPUT.studentId,
      startsFrom: "2026-03-01",
      endsTo: "2026-09-30",
      status: "EM_DIA",
    } as const;
    assert.deepEqual(listContractsInputSchema.parse(filters), { page: 1, query: "", ...filters });
    assert.deepEqual(
      [
        { payerId: "not-a-uuid" },
        { studentId: "not-a-uuid" },
        { startsFrom: "2026-02-30" },
        { endsTo: "2026-13-01" },
        { status: "UNKNOWN" },
      ].map((invalid) => listContractsInputSchema.safeParse(invalid).success),
      [false, false, false, false, false],
    );
  });
  void it("defaults the list and trims a search", () => {
    assert.deepEqual(listContractsInputSchema.parse({}), { page: 1, query: "" });
    assert.deepEqual(listContractsInputSchema.parse({ page: 2, query: "  Ana  " }), {
      page: 2,
      query: "Ana",
    });
    assert.deepEqual(contractPartySearchInputSchema.parse({ query: "  Patrícia  " }), {
      query: "Patrícia",
    });
  });
  void it("rejects invalid pages and searches longer than 80 characters", () => {
    assert.equal(listContractsInputSchema.safeParse({ page: 0 }).success, false);
    assert.equal(listContractsInputSchema.safeParse({ query: TOO_LONG_QUERY }).success, false);
    assert.equal(
      contractPartySearchInputSchema.safeParse({ query: TOO_LONG_QUERY }).success,
      false,
    );
  });
});

void describe("inline contract payer input", () => {
  void it("preserves the serialized P05 input for persisted command fingerprints", () => {
    assert.equal(
      JSON.stringify(createMonthlyContractInputSchema.parse(VALID_INPUT)),
      JSON.stringify(VALID_INPUT),
    );
  });

  for (const document of [
    {},
    { documentType: null, documentNumber: null },
    { documentType: "RG" },
  ]) {
    void it(`requires the payer document for ${JSON.stringify(document)}`, () => {
      const { payerId: _payerId, ...contract } = VALID_INPUT;
      const result = createMonthlyContractInputSchema.safeParse({
        ...contract,
        newPayer: { name: "Maria", phone: "123", ...document },
      });
      assert.equal(result.success, false);
      assert.deepEqual(
        result.error.issues.map((issue) => issue.path),
        [["newPayer", "documentNumber"]],
      );
    });
  }

  for (const document of [
    { documentType: "CPF", documentNumber: "123.456.789-00" },
    { documentType: "RG", documentNumber: "12.345.678-X" },
  ]) {
    void it(`accepts an inline payer with ${JSON.stringify(document)}`, () => {
      const { payerId: _payerId, ...contract } = VALID_INPUT;
      const payer = {
        name: "  Maria  ",
        phone: " 123 ",
        email: " maria@example.com ",
        ...document,
      };
      const parsed = createMonthlyContractInputSchema.parse({ ...contract, newPayer: payer });
      assert.deepEqual(parsed.newPayer, {
        ...document,
        name: "Maria",
        phone: "123",
        email: "maria@example.com",
      });
      assert.equal(parsed.payerId, undefined);
    });
  }
});

void it("normalizes document text and reports errors at fields the contract form can address", () => {
  const { payerId: _payerId, ...contract } = VALID_INPUT;
  const parsed = createMonthlyContractInputSchema.parse({
    ...contract,
    newPayer: { name: "Maria", phone: "123", documentType: "RG", documentNumber: " 123 " },
  });
  assert.equal(parsed.newPayer?.documentNumber, "123");
  const blank = createMonthlyContractInputSchema.safeParse({
    ...contract,
    newPayer: { name: "Maria", phone: "123", documentType: "RG", documentNumber: " " },
  });
  assert.equal(blank.success, false);
  assert.deepEqual(
    [...new Set(blank.error?.issues.map(({ path }) => path.join(".")))],
    ["newPayer.documentNumber"],
  );
  const missing = createMonthlyContractInputSchema.safeParse(contract);
  assert.deepEqual(
    missing.error?.issues.map(({ path, message }) => ({ path, message })),
    [{ path: ["payerId"], message: "Selecione um pagador existente ou cadastre um novo." }],
  );
  const untyped = createMonthlyContractInputSchema.safeParse({
    ...contract,
    newPayer: { name: "Maria", phone: "123", documentNumber: "123" },
  });
  assert.deepEqual(
    untyped.error?.issues.map(({ path, message }) => ({ path, message })),
    [
      {
        path: ["newPayer", "documentType"],
        message: "Informe o tipo do documento quando preencher o numero.",
      },
    ],
  );
});

void describe("invalid inline contract payer input", () => {
  for (const [label, payer] of [
    ["blank name", { name: " " }],
    ["number without type", { name: "Maria", documentNumber: "123" }],
    ["number with null type", { name: "Maria", documentType: null, documentNumber: "123" }],
    ["unknown type", { name: "Maria", documentType: "CNPJ" }],
    ["untyped legacy input", { name: "Maria", taxId: "123" }],
  ] as const) {
    void it(`rejects an inline payer with ${label}`, () => {
      const { payerId: _payerId, ...contract } = VALID_INPUT;
      assert.equal(
        createMonthlyContractInputSchema.safeParse({ ...contract, newPayer: payer }).success,
        false,
      );
    });
  }
  void it("requires exactly one payer source", () => {
    const { payerId: _payerId, ...contract } = VALID_INPUT;
    assert.equal(createMonthlyContractInputSchema.safeParse(contract).success, false);
    assert.equal(
      createMonthlyContractInputSchema.safeParse({ ...VALID_INPUT, newPayer: { name: "Maria" } })
        .success,
      false,
    );
  });
});

void describe("special installment count", () => {
  for (const installmentCount of [1, 3, 12]) {
    void it(`accepts ${installmentCount} installments within the term`, () => {
      assert.equal(
        createMonthlyContractInputSchema.parse({ ...VALID_INPUT, installmentCount })
          .installmentCount,
        installmentCount,
      );
    });
  }
  for (const installmentCount of [0, -1, 1.5, 121, Number.POSITIVE_INFINITY]) {
    void it(`rejects ${installmentCount} at the quantity field`, () => {
      const result = createMonthlyContractInputSchema.safeParse({
        ...VALID_INPUT,
        installmentCount,
      });
      assert.equal(result.success, false);
      assert.deepEqual(
        [...new Set(result.error?.issues.map((issue) => issue.path.join(".")))],
        ["installmentCount"],
      );
    });
  }
});

void describe("book schedule payment method", () => {
  void it("leaves the method for the payment registration", () => {
    const schedule = [{ externalInstallments: 1 }, { method: "PIX", externalInstallments: 1 }];
    const parsed = createMonthlyContractInputSchema.parse({
      ...VALID_INPUT,
      material: { ...VALID_INPUT.material, schedule },
    });
    assert.deepEqual(
      parsed.material?.schedule?.map((line) => line.method),
      [undefined, "PIX"],
    );
  });

  void it("needs a method before card installments or a fee", () => {
    for (const line of [{ externalInstallments: 2 }, { externalInstallments: 1, cardFeePct: 3 }]) {
      const result = createMonthlyContractInputSchema.safeParse({
        ...VALID_INPUT,
        material: { ...VALID_INPUT.material, schedule: [line] },
      });
      assert.equal(result.success, false);
      assert.match(result.error?.issues[0]?.message ?? "", /forma de pagamento/);
    }
  });
});

void describe("contract books", () => {
  const stageId = "00000000-0000-4000-8000-0000000000a1";
  const { material, ...contract } = VALID_INPUT;
  const acquisition = {
    ...material,
    stageIds: [stageId],
    payment: "CASH" as const,
    installmentCount: 1,
    schedule: [{ externalInstallments: 1 }],
  };
  const charged = { stageId, acquisitionSemester: null, acquisition };
  const renewedFromId = "00000000-0000-4000-8000-0000000000b1";

  void it("accepts a charged book without a payment method, in a new contract and a renewal", () => {
    for (const origin of [{}, { renewedFromId }]) {
      const parsed = createMonthlyContractInputSchema.parse({
        ...contract,
        ...origin,
        books: [charged],
      });
      assert.deepEqual(parsed.books, [charged]);
    }
  });

  const parseBookDates = (
    ...dates: string[]
  ): ReturnType<typeof createMonthlyContractInputSchema.safeParse> =>
    createMonthlyContractInputSchema.safeParse({
      ...contract,
      books: [
        {
          ...charged,
          acquisition: {
            ...acquisition,
            firstDueDate: dates[0],
            schedule: dates.map((dueDate) => ({ externalInstallments: 1, dueDate })),
          },
        },
      ],
    });

  void it("accepts a book due outside the term and still refuses dates out of order", () => {
    const outside = parseBookDates("2020-01-10", "2040-01-10");
    assert.deepEqual(contractBookDueDates(outside.data!), ["2020-01-10", "2040-01-10"]);
    assert.deepEqual(
      parseBookDates("2040-01-10", "2020-01-10").error?.issues.map((issue) => issue.message),
      ["Confira a ordem dos vencimentos do livro."],
    );
  });

  void it("refuses a book that is only planned, in a new contract and a renewal", () => {
    const planned = [
      { stageId, acquisitionSemester: 1 },
      { stageId, acquisitionSemester: null, agreedPriceCents: 50000 },
      { stageId: null, acquisitionSemester: null },
    ];
    for (const origin of [{}, { renewedFromId }])
      for (const book of planned) {
        const result = createMonthlyContractInputSchema.safeParse({
          ...contract,
          ...origin,
          books: [book],
        });
        assert.deepEqual(
          result.error?.issues.map((issue) => [issue.path, issue.message]),
          [
            [
              ["books"],
              "Todo livro do contrato gera uma cobrança. Escolha o livro e confira os termos, ou remova-o.",
            ],
          ],
        );
      }
  });

  void it("still accepts a contract without books", () => {
    assert.deepEqual(createMonthlyContractInputSchema.parse({ ...contract, books: [] }).books, []);
  });
});

void describe("payer documents", () => {
  const payer = { name: "Maria", phone: "(11) 91234-5678" };

  void it("accepts an RG beside a CPF", () => {
    const parsed = payerCreateInputSchema.safeParse({
      ...payer,
      documentType: "CPF",
      documentNumber: "529.982.247-25",
      additionalRg: "12.345.678-X",
    });
    assert.equal(parsed.success, true);
  });

  void it("keeps an RG without CPF in the document pair", () => {
    assert.equal(
      payerCreateInputSchema.safeParse({ ...payer, documentType: "RG", documentNumber: "1234567" })
        .success,
      true,
    );
    const misplaced = payerCreateInputSchema.safeParse({
      ...payer,
      documentType: "RG",
      documentNumber: "1234567",
      additionalRg: "7654321",
    });
    assert.equal(misplaced.success, false);
    assert.deepEqual(misplaced.error?.issues[0]?.path, ["additionalRg"]);
  });
});
