import assert from "node:assert/strict";
import { it } from "node:test";
import {
  contractInputFromFields,
  contractPreview,
  emptyContractFields,
  payerDocumentFields,
} from "../../src/features/contracts/contract-form-model.js";
import { fieldErrors } from "../../src/features/contracts/new-contract-state.js";

const COMMAND = "00000000-0000-4000-8000-000000000001";
const fields = {
  ...emptyContractFields,
  studentId: "00000000-0000-4000-8000-000000000002",
  payerId: "00000000-0000-4000-8000-000000000003",
  agreedOn: "15/03/2026",
  endsOn: "31/03/2027",
  firstDueDate: "31/03/2026",
  monthlyAmount: "250,00",
  materialStageIds: "00000000-0000-4000-8000-000000000004",
  materialCategory: "ADULT",
  materialTotal: "10000",
  materialQuoteVersion: "a".repeat(64),
  payerName: " Maria ",
  payerCpf: "",
  payerRg: "12.345.678-X",
  payerPhone: " 123 ",
  payerEmail: "maria@example.com",
};

void it("submits only the active payer source without consuming either draft", () => {
  const existing = contractInputFromFields(fields, COMMAND);
  assert.equal(existing.success, true);
  assert.equal(existing.data?.payerId, fields.payerId);
  assert.equal(existing.data?.newPayer, undefined);
  const created = contractInputFromFields({ ...fields, payerMode: "create" }, COMMAND);
  assert.deepEqual(created.data?.newPayer, {
    name: "Maria",
    documentType: "RG",
    documentNumber: "12.345.678-X",
    phone: "123",
    email: "maria@example.com",
  });
  assert.equal(created.data?.payerId, undefined);
  assert.deepEqual(contractInputFromFields(fields, COMMAND), existing);
});

void it("ignores an invalid inactive draft and directs document errors to its control", () => {
  const draft = { ...fields, payerName: "", payerRg: "" };
  assert.equal(contractInputFromFields(draft, COMMAND).success, true);
  const parsed = contractInputFromFields({ ...draft, payerMode: "create" }, COMMAND);
  assert.deepEqual(fieldErrors(parsed, false), {
    payerName: "Campo obrigatorio.",
    payerCpf: "Informe o CPF ou RG do pagador.",
  });
});

void it("keeps the payer CPF in the document pair and the RG beside it", () => {
  const both = contractInputFromFields(
    { ...fields, payerMode: "create", payerCpf: "529.982.247-25" },
    COMMAND,
  );
  assert.deepEqual(both.data?.newPayer, {
    name: "Maria",
    documentType: "CPF",
    documentNumber: "529.982.247-25",
    additionalRg: "12.345.678-X",
    phone: "123",
    email: "maria@example.com",
  });
  assert.deepEqual(
    payerDocumentFields({
      documentType: "CPF",
      documentNumber: "529.982.247-25",
      additionalRg: "12.345.678-X",
    }),
    { payerCpf: "529.982.247-25", payerRg: "12.345.678-X" },
  );
  // A legacy payer with only an RG keeps it in the pair and still shows it as RG.
  assert.deepEqual(
    payerDocumentFields({ documentType: "RG", documentNumber: "1234567", additionalRg: null }),
    { payerCpf: "", payerRg: "1234567" },
  );
});

void it("sends blank optional contact fields as absent", () => {
  const parsed = contractInputFromFields(
    {
      ...fields,
      payerMode: "create",
      payerPhone: " ",
    },
    COMMAND,
  );
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data?.newPayer, {
    name: "Maria",
    documentType: "RG",
    documentNumber: "12.345.678-X",
    phone: undefined,
    email: "maria@example.com",
  });
});

void it("derives the start and monthly plan from the first payment and end dates", () => {
  const parsed = contractInputFromFields(fields, COMMAND);
  assert.equal(parsed.data?.startsOn, "2026-03-31");
  assert.equal(parsed.data?.firstDueDate, "2026-03-31");
  assert.equal(parsed.data?.durationMonths, 12);
  const shorter = contractInputFromFields({ ...fields, endsOn: "30/09/2026" }, COMMAND);
  assert.equal(shorter.data?.durationMonths, 6);
  const preview = contractPreview(
    { ...fields, endsOn: "30/09/2026" },
    { tuitionCeilingCents: 25_000, maximumDiscountPct: 20, punctualityDiscountPct: 0 },
  );
  assert.equal(preview?.endsOn, "2026-09-30");
  assert.equal(preview?.principalAmountCents, 150_000);
  assert.equal(preview?.installments.length, 6);
  assert.equal(preview?.installments[0]?.dueDate, "2026-03-31");
});

for (const [firstDueDate, endsOn] of [
  ["31/01/2026", "28/02/2026"],
  ["31/01/2028", "29/02/2028"],
  ["31/12/2026", "31/01/2027"],
] as const) {
  void it(`calculates one calendar month from ${firstDueDate} to ${endsOn}`, () => {
    const parsed = contractInputFromFields({ ...fields, firstDueDate, endsOn }, COMMAND);
    assert.equal(parsed.data?.durationMonths, 1);
  });
}

for (const [endsOn, months] of [
  ["17/03/2028", 13],
  ["20/03/2028", 13],
  ["18/05/2028", 15],
] as const) {
  void it(`keeps the selected end and rounds the term for ${endsOn}`, () => {
    const parsed = contractInputFromFields(
      { ...fields, materialPayment: "NONE", firstDueDate: "18/02/2027", endsOn },
      COMMAND,
    );
    assert.equal(parsed.data?.durationMonths, months);
    // Without chosen books the contract reserves none; the material step adds them explicitly.
    assert.deepEqual(parsed.data?.books, []);
    assert.equal(parsed.data?.endsOn, endsOn.split("/").toReversed().join("-"));
  });
}

for (const endsOn of ["", "31/02/2027", "31/03/2026", "28/02/2026", "30/04/2037"]) {
  void it(`rejects an invalid or nonmonthly term ending on ${endsOn}`, () => {
    const parsed = contractInputFromFields({ ...fields, endsOn }, COMMAND);
    assert.equal(parsed.success, false);
    assert.deepEqual(fieldErrors(parsed, false), {
      endsOn: "Informe uma data final posterior ao início, com vigência de até 120 meses.",
    });
  });
}
