import assert from "node:assert/strict";
import { test } from "node:test";
import { previewStudentContract } from "@lazuli/domain";
import { contractPreviewPdfPayloadSchema } from "@lazuli/job-contracts";
import { studentContractExamples } from "../../../domain/test/support/student-contract-examples.js";
import { studentContractPdf } from "../../src/exports/contract/pdf.js";
import { contractFields } from "../../src/exports/contract/template.js";

void test("Hatchet receives only an artifact identifier", () => {
  const artifactId = "234fc16b-129a-4293-81a7-eb979fca4180";
  assert.deepEqual(contractPreviewPdfPayloadSchema.parse({ artifactId }), { artifactId });
  assert.equal(
    contractPreviewPdfPayloadSchema.safeParse({ artifactId, student: { name: "Example" } }).success,
    false,
  );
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
  assert.match(fields.clauses[1]?.paragraphs.join(" ") ?? "", /R\$ 264,00.*R\$ 243,90/u);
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
