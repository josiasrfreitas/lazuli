import assert from "node:assert/strict";
import { it } from "node:test";
import {
  contractPreviewFingerprint,
  contractPreviewPerson,
  supplementContractPerson,
} from "@lazuli/domain";
import { createCaller, downloadContractPreviewDocx, downloadContractPreviewPdf } from "@lazuli/api";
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
  assert.equal(snapshot.student.rg, null);
  assert.equal(snapshot.enrollmentFeeCents, 5000);
  assert.equal(snapshot.contractualObservations, input.observations);
  assert.equal(snapshot.imageClause, "included");
  assert.equal(snapshot.issuedOn, source.today);
});

void it("builds a draft using only a registered RG and structured address", async () => {
  const contact = {
    ...source.profile.contact,
    birthDate: "2000-02-29",
    documentType: "RG",
    documentNumber: "12.345.678-X",
  };
  const address = {
    id: "c4d66d3d-8b51-4369-899f-8cf214b6ff5f",
    street: "Rua A",
    number: "12",
    complement: null,
    neighborhood: "Centro",
    postalCode: "57000-000",
    city: "Maceió",
    state: "AL",
  };
  const student = contractPreviewPerson(contact, address);
  const previewFingerprint = await contractPreviewFingerprint({
    ...source.terms,
    student,
    contractingParty: student,
    materialOffers: [],
    issuedOn: source.today,
    imageClause: "included",
    contractualObservations: input.observations,
  });
  const snapshot = await contractPreviewSnapshot(
    { ...input, studentValues: {}, partyValues: {}, previewFingerprint },
    { ...source, profile: { contact, address, guardian: null } },
  );
  assert.equal(snapshot.student.cpf, null);
  assert.equal(snapshot.student.rg, "12.345.678-X");
  assert.equal(snapshot.contractingParty.rg, "12.345.678-X");
  assert.equal(snapshot.student.address, "Rua A, 12, Centro, 57000-000");
  assert.equal(snapshot.student.cityState, "Maceió/AL");
});

void it("prints only the typed contracting party when another person signs, even with a registered guardian", async () => {
  const partyValues = {
    name: "Pessoa Contratante",
    cpf: "52998224725",
    rg: "778899",
    birthDate: "10/05/1980",
    phone: "79911112222",
    email: "contratante@example.org",
    address: "Rua B, 20",
    cityState: "Lagarto/SE",
  };
  const withGuardian: typeof source = {
    ...source,
    profile: {
      ...source.profile,
      guardian: {
        id: "0b8f9f0e-3c55-4d0e-9b8b-2a5c4b0f3a11",
        fullName: "Responsável Cadastrado",
        documentNumber: "11144477735",
        documentType: "CPF",
        email: "responsavel@example.org",
        phone: "79933334444",
        relationship: "Mãe",
        address: null,
      },
    },
  };
  const other = { ...input, signer: "other" as const, partyValues };
  const student = supplementContractPerson(
    contractPreviewPerson(source.profile.contact, source.profile.address),
    { values: input.studentValues, today: source.today },
  );
  const contractingParty = supplementContractPerson(contractPreviewPerson(null, null), {
    values: partyValues,
    today: source.today,
  });
  const previewFingerprint = await contractPreviewFingerprint({
    ...source.terms,
    student,
    contractingParty,
    materialOffers: [],
    enrollmentFeeCents: 5000,
    imageClause: "included",
    issuedOn: source.today,
    contractualObservations: input.observations,
  });
  const snapshot = await contractPreviewSnapshot({ ...other, previewFingerprint }, withGuardian);
  assert.equal(snapshot.contractingParty.name, "Pessoa Contratante");
  assert.equal(snapshot.contractingParty.cpf, partyValues.cpf);
  assert.equal(snapshot.contractingParty.email, partyValues.email);
  assert.notEqual(snapshot.contractingParty.phone, "79933334444");
  const noGuardian = await contractPreviewSnapshot({ ...other, previewFingerprint }, source);
  assert.deepEqual(noGuardian.contractingParty, snapshot.contractingParty);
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
    await assert.rejects(
      api.students.saveContractDetails({
        studentId: input.studentId,
        studentValues: { rg: "1234567" },
      }),
      { code },
    );
    await assert.rejects(api.finance.requestContractPreviewPdf(input), { code });
    await assert.rejects(api.finance.contractPreviewPdfStatus({ id: input.contractId }), { code });
    await assert.rejects(api.finance.requestContractPreviewDocx(input), { code });
    await assert.rejects(api.finance.contractPreviewDocxStatus({ id: input.contractId }), { code });
    const docx = await downloadContractPreviewDocx(ctx, input.contractId);
    assert.equal(docx.status, 403);
    const response = await downloadContractPreviewPdf(ctx, input.contractId);
    assert.equal(response.status, 403);
  }
});
