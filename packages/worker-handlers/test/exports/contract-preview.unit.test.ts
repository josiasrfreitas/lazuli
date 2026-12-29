import assert from "node:assert/strict";
import { test } from "node:test";
import { previewStudentContract } from "@lazuli/domain";
import {
  contractPreviewDocxPayloadSchema,
  contractPreviewPdfPayloadSchema,
} from "@lazuli/job-contracts";
import { studentContractExamples } from "../../../domain/test/support/student-contract-examples.js";
import { studentContractDocx } from "../../src/exports/contract/docx.js";
import { studentContractPdf } from "../../src/exports/contract/pdf.js";
import { contractFields } from "../../src/exports/contract/template.js";

void test("Hatchet receives only an artifact identifier", () => {
  const artifactId = "234fc16b-129a-4293-81a7-eb979fca4180";
  for (const schema of [contractPreviewPdfPayloadSchema, contractPreviewDocxPayloadSchema]) {
    assert.deepEqual(schema.parse({ artifactId }), { artifactId });
    assert.equal(schema.safeParse({ artifactId, student: { name: "Example" } }).success, false);
  }
});

void test("the printable draft keeps observations and amounts and omits only clause VI on request", () => {
  const fields = contractFields(
    previewStudentContract({
      ...studentContractExamples.EX3,
      contractualObservations: "Acordo especial.\nSegunda linha.",
      nominalMonthlyCents: 26400,
      onTimeMonthlyCents: 24390,
    }),
  );
  assert.equal(fields.values[1]?.[2], "INTEGRAL: R$ 0,00");
  assert.deepEqual(fields.observations, [
    "Material TRS1 / TRS2 já pago em 15/01/2026.",
    "Acordo especial.",
    "Segunda linha.",
  ]);
  assert.equal(fields.clauses.length, 6);
  assert.equal(fields.clauses.at(-1)?.heading, "CLÁUSULA SÉTIMA – DO FORO");
  const values = fields.clauses[1]!.paragraphs.filter((block) => typeof block === "string");
  assert.match(values.join(" "), /R\$ 264,00.*R\$ 243,90/u);
});

void test("the complete EX1 PDF embeds the logo, both font weights and three pages", async () => {
  const requestId = "37876528-62af-406c-84f9-8ff57f0c99bc";
  const bytes = await studentContractPdf(
    previewStudentContract(studentContractExamples.EX1),
    requestId,
  );
  const pdf = bytes.toString("latin1");
  assert.match(pdf, /^%PDF-/u);
  assert.match(pdf, /\/RequestId \d+ 0 R/u);
  assert.ok(pdf.includes("(" + requestId + ")"));
  assert.ok(pdf.includes("(contract-preview-pdf)"));
  assert.ok(pdf.includes("(Lazuli)"));
  assert.equal(pdf.match(/\/Type \/Page\b/gu)?.length, 3);
  assert.match(pdf, /\/Subtype \/Image/u);
  assert.match(pdf, /EBGaramond-Regular/u);
  assert.match(pdf, /EBGaramond-Bold/u);
});

void test("the renderer refuses a draft with missing fields", async () => {
  const incomplete = previewStudentContract({
    ...studentContractExamples.EX1,
    contractingParty: null,
  });
  await assert.rejects(
    studentContractPdf(incomplete, "37876528-62af-406c-84f9-8ff57f0c99bc"),
    /Confirmar contratante/u,
  );
});

void test("single and paired documents retain their labels without placeholder values", () => {
  const example = studentContractExamples.EX1;
  const student = { ...example.student, cpf: null, rg: "12.345.678-X" };
  const contractingParty = { ...example.student, rg: null };
  const draft = previewStudentContract({ ...example, student, contractingParty });
  assert.deepEqual(draft.pending, []);
  const fields = contractFields(draft);
  assert.deepEqual(fields.student[1]?.slice(2), ["RG", student.rg]);
  assert.deepEqual(fields.contractingParty[1]?.slice(2), ["CPF", contractingParty.cpf]);
  assert.equal(fields.contractingParty[2]?.[2], "NASC.");
  const both = contractFields(
    previewStudentContract({ ...example, student: { ...student, cpf: contractingParty.cpf } }),
  );
  assert.deepEqual(both.student[2]?.slice(2), ["RG", student.rg]);
  assert.equal(both.student[3]?.[2], "NASC.");
  const missing = previewStudentContract({
    ...example,
    student: { ...student, rg: "A conferir" },
    contractingParty: { ...contractingParty, cpf: null },
  });
  assert.deepEqual(missing.pending, ["CPF ou RG do contratante", "CPF ou RG do aluno"]);
  assert.throws(() => contractFields(missing), /CPF ou RG/u);
});

const monthlyOf = (change: object): string[] => {
  const preview = previewStudentContract({ ...studentContractExamples.EX1, ...change });
  return contractFields(preview).clauses.flatMap(({ paragraphs }) =>
    paragraphs.map((block) => (typeof block === "string" ? block : JSON.stringify(block))),
  );
};

void test("only the clause of the monthly amount changes, and only with a fixed discount", () => {
  const agreed = { nominalMonthlyCents: 30_000, onTimeMonthlyCents: 27_550 };
  const plain = monthlyOf(agreed);
  const drafted = plain.filter((text) => text.startsWith("§3º - O valor mensal do curso"));
  assert.deepEqual(drafted, [
    "§3º - O valor mensal do curso é de R$ 300,00. Contudo, será concedido desconto de pontualidade, de caráter condicional, aos pagamentos efetuados até a data do vencimento, reduzindo o valor da mensalidade para R$ 275,50. Em caso de atraso, além da perda do desconto, incidem multa moratória de 2%, juros de 1% ao mês e correção monetária pelo IPC.",
  ]);
  // The same words of the draft, with what was approved for the discount.
  const approved = drafted[0]!
    .replace("R$ 300,00.", "R$ 300,00, com desconto fixo de R$ 10,00, ficando em R$ 290,00.")
    .replace("perda do desconto,", "perda do desconto de pontualidade,");
  assert.deepEqual(
    monthlyOf({ ...agreed, fixedDiscountCents: 1_000 }),
    plain.map((text) => (text === drafted[0] ? approved : text)),
  );
  assert.deepEqual(
    monthlyOf({ ...agreed, fixedDiscountCents: 1_000, fixedDiscountVaries: true }),
    plain,
  );
});

void test("a course agreed by its total changes only that clause, with its table in both files", async () => {
  const plain = contractFields(previewStudentContract(studentContractExamples.EX1)).clauses;
  const tuitionSchedule = Array.from({ length: 60 }, (_item, index) => ({
    dueDate: `${2027 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-10`,
    cents: index === 0 ? 40_000 : 25_000,
  }));
  const preview = previewStudentContract({
    ...studentContractExamples.EX1,
    tuitionSchedule,
    tuitionInstallmentsCents: tuitionSchedule.map(({ cents }) => cents),
  });
  const { clauses } = contractFields(preview);
  const changed = clauses.flatMap(({ paragraphs }, at) =>
    paragraphs.filter((block) => !plain[at]!.paragraphs.includes(block)),
  );
  assert.equal(changed.length, 3);
  const [text, table, rest] = changed;
  assert.ok(typeof text === "string" && typeof rest === "string");
  assert.match(text, /^§3º - O valor total do curso é de R\$ 15\.150,00/u);
  assert.ok(typeof table === "object" && table.schedule.length === 61);
  assert.match(rest, /^Será concedido desconto/u);
  const requestId = "37876528-62af-406c-84f9-8ff57f0c99bc";
  const bytes = await studentContractPdf(preview, requestId);
  const pdf = bytes.toString("latin1");
  assert.equal(pdf.match(/\/Type \/Page\b/gu)?.length, 5);
  const docx = await studentContractDocx(preview, requestId);
  assert.ok(docx.length > 0);
});
