import assert from "node:assert/strict";
import { it } from "node:test";
import { contractPreviewFingerprint } from "@lazuli/domain";
import { createCaller, downloadContractPreviewPdf } from "@lazuli/api";
import { contextFor, TEACHER_FIXTURE } from "../support/support.js";
import { requestContractPreviewPdfSchema } from "@lazuli/validators";
import { contractPreviewSnapshot } from "../../src/finance/contract-preview-pdf.js";

const input = requestContractPreviewPdfSchema.parse({
  contractId: "604010ee-5570-4ba8-856d-c58a30bbbdaa",
  studentId: "e01deb15-b298-4f89-b99d-7fe825aee7de",
  signer: "student",
  previewFingerprint: "0".repeat(64),
  studentValues: {
    name: "Substituição indevida",
    birthDate: "29/02/2000",
    address: "Rua A",
    cityState: "Lagarto/SE",
  },
  partyValues: { rg: "1234", cpf: "99999999999" },
  waived: true,
  observations: "Primeira linha\nSegunda linha",
  includeImageClause: true,
});

const source: Parameters<typeof contractPreviewSnapshot>[1] = {
  today: "2026-12-12",
  profile: {
    contact: {
      fullName: "Aluno",
      birthDate: null,
      documentNumber: "11111111111",
      documentType: "CPF",
      email: "aluno@example.org",
      phone: "79900000000",
      status: "ACTIVE",
    },
    address: null,
    guardian: null,
  },
  terms: {
    classLabel: "Turma",
    stages: ["S1"],
    enrollmentFeeCents: 5000,
    tuitionInstallmentsCents: [24000],
    firstTuitionDueDate: "2027-02-05",
    nominalMonthlyCents: 25000,
    onTimeMonthlyCents: 24000,
    materialInstallmentsCents: [69500],
    priorMaterialPayments: [],
  },
};

async function fingerprint(fee: number, imageClause: "included" | "omitted"): Promise<string> {
  const student = {
    name: "Aluno",
    cpf: "11111111111",
    birthDate: "2000-02-29",
    email: "aluno@example.org",
    phone: "79900000000",
    address: "Rua A",
    cityState: "Lagarto/SE",
  };
  return contractPreviewFingerprint({
    ...source.terms,
    student,
    contractingParty: { ...student, rg: "1234" },
    materialOffers: [],
    enrollmentFeeCents: fee,
    imageClause,
    issuedOn: source.today,
    contractualObservations: input.observations,
  });
}

void it("builds only printable values and cannot override registered identity or a charged fee", async () => {
  const snapshot = await contractPreviewSnapshot(
    { ...input, previewFingerprint: await fingerprint(5000, "included") },
    source,
  );
  assert.equal(snapshot.student.name, "Aluno");
  assert.equal(snapshot.student.birthDate, "2000-02-29");
  assert.equal(snapshot.contractingParty.cpf, "11111111111");
  assert.equal(snapshot.contractingParty.rg, "1234");
  assert.equal("rg" in snapshot.student, false);
  assert.equal(snapshot.enrollmentFeeCents, 5000);
  assert.equal(snapshot.contractualObservations, input.observations);
  assert.equal(snapshot.imageClause, "included");
  assert.equal(snapshot.issuedOn, source.today);
});

void it("rejects forged terms, missing guardians, impossible dates and incomplete contracts", async () => {
  assert.equal(
    requestContractPreviewPdfSchema.safeParse({ ...input, tuitionInstallmentsCents: [0] }).success,
    false,
  );
  await assert.rejects(
    () => contractPreviewSnapshot({ ...input, signer: "guardian" }, source),
    /responsável/,
  );
  await assert.rejects(
    () =>
      contractPreviewSnapshot(
        { ...input, studentValues: { ...input.studentValues, birthDate: "29/02/2001" } },
        source,
      ),
    /Complete/,
  );
  const unpriced = { ...source, terms: { ...source.terms, enrollmentFeeCents: null } };
  await assert.rejects(
    () => contractPreviewSnapshot({ ...input, waived: false }, unpriced),
    /Complete/,
  );
  const result = await contractPreviewSnapshot(
    { ...input, includeImageClause: false, previewFingerprint: await fingerprint(0, "omitted") },
    unpriced,
  );
  assert.equal(result.enrollmentFeeCents, 0);
  assert.equal(result.imageClause, "omitted");
});

void it("refuses a PDF after the tuition agreement changed since preview", async () => {
  const previewFingerprint = await fingerprint(5000, "included");
  await assert.rejects(
    contractPreviewSnapshot(
      { ...input, previewFingerprint },
      {
        ...source,
        terms: { ...source.terms, tuitionInstallmentsCents: [26000] },
      },
    ),
    { code: "CONFLICT" },
  );
});

void it("denies teachers and guests at request, status and download", async () => {
  for (const staff of [TEACHER_FIXTURE, null]) {
    const ctx = contextFor(staff);
    const code = staff ? "FORBIDDEN" : "UNAUTHORIZED";
    const api = createCaller(ctx);
    await assert.rejects(api.finance.requestContractPreviewPdf(input), { code });
    await assert.rejects(api.finance.contractPreviewPdfStatus({ id: input.contractId }), { code });
    const response = await downloadContractPreviewPdf(ctx, input.contractId);
    assert.equal(response.status, 403);
  }
});
