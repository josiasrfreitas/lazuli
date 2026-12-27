import assert from "node:assert/strict";
import { test } from "node:test";
import { previewStudentContract } from "../src/index.js";
import { studentContractExamples } from "./support/student-contract-examples.js";

void test("EX1 preserva dois livros e apresenta duas condições de compra sem somar a alternativa ao integral", () => {
  const preview = previewStudentContract(studentContractExamples.EX1);
  assert.equal(preview.stages, "FLU1 / FLU2");
  assert.deepEqual(preview.tuition, { total: "R$ 2.880,00", payment: "12 × R$ 240,00" });
  assert.deepEqual(preview.material, { total: "R$ 1.390,00", payment: "2 × R$ 695,00" });
  assert.equal(preview.firstTuitionDueDate, "05/02/2027");
  assert.equal(preview.nominalMonthly, "R$ 250,00");
  assert.equal(preview.onTimeMonthly, "R$ 240,00");
  assert.equal(
    preview.observations,
    "Material FLU1 / FLU2 até 08/01/2027: R$ 1.390,00 à vista ou em até 12 × R$ 136,00.",
  );
  assert.equal(preview.issuedOn, "11 de dezembro de 2026");
});

void test("EX2 deixa segundo estágio vazio e conserva linhas livres após a condição do livro", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX2,
    contractualObservations: "Linha um.\nLinha dois.  ",
  });
  assert.equal(preview.stages, "ESS2");
  assert.deepEqual(preview.tuition, { total: "R$ 1.440,00", payment: "6 × R$ 240,00" });
  assert.deepEqual(preview.material, { total: "R$ 695,00", payment: "1 × R$ 695,00" });
  assert.equal(
    preview.observations,
    "Material ESS2 até 08/01/2027: R$ 695,00 à vista ou em até 6 × R$ 136,00.\nLinha um.\nLinha dois.  ",
  );
});

void test("EX3 conserva o histórico pago em outro período e a variante documental observada", () => {
  const preview = previewStudentContract(studentContractExamples.EX3);
  assert.equal(preview.firstTuitionDueDate, "28/02/2027");
  assert.equal(preview.enrollmentFee, "R$ 0,00");
  assert.deepEqual(preview.material, { total: "R$ 0,00", payment: "0 × R$ 0,00" });
  assert.equal(preview.observations, "Material TRS1 / TRS2 já pago em 15/01/2026.");
  assert.equal(preview.imageClause, "omitted");
  assert.equal(preview.stages, "");
  assert.deepEqual(preview.pending, []);
});

void test("valor ausente, variante a confirmar e parcelas com diferença de centavos ficam distinguíveis", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX1,
    materialInstallmentsCents: null,
    imageClause: null,
    tuitionInstallmentsCents: [3333, 3333, 3334],
    contractingParty: null,
  });
  assert.equal(preview.material, null);
  assert.deepEqual(preview.tuition, { total: "R$ 100,00", payment: "2 × R$ 33,33 + 1 × R$ 33,34" });
  assert.ok(preview.pending.includes("Conferir parcelas do material"));
  assert.ok(preview.pending.includes("Confirmar contratante"));
  assert.ok(preview.pending.includes("Conferir variante da cláusula de imagem e voz"));
});

void test("rejeita data civil impossível e centavos negativos", () => {
  assert.throws(
    () => previewStudentContract({ ...studentContractExamples.EX1, issuedOn: "2027-02-29" }),
    /Data civil inválida/,
  );
  assert.throws(
    () =>
      previewStudentContract({ ...studentContractExamples.EX1, materialInstallmentsCents: [-1] }),
    /Valor em centavos inválido/,
  );
});

void test("expõe divergências de juros e pontualidade sem mudar as regras do contrato", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX1,
    financialRules: {
      interestPctMonthly: 2,
      cancellationFeePct: 20,
      discountIncludesDueDate: true,
      lateFeePct: 2,
      correctionIndex: "IPC",
    },
  });
  assert.deepEqual(preview.clauseReview, [
    "Conferir juros de 1% ao mês.",
    "Conferir desconto antes do vencimento e no próprio dia.",
  ]);
});

void test("os exemplos podem ser gerados mesmo com cláusulas para revisão", () => {
  for (const example of Object.values(studentContractExamples)) {
    const preview = previewStudentContract(example);
    assert.deepEqual(preview.pending, []);
    assert.ok(preview.clauseReview.length);
  }
});

void test("CPF e RG são alternativas para aluno e contratante", () => {
  const example = studentContractExamples.EX1;
  for (const role of ["student", "contractingParty"] as const) {
    const person = example[role];
    assert.ok(person);
    for (const documents of [
      { cpf: "52998224725", rg: " " },
      { cpf: " ", rg: "1234567" },
      { cpf: "52998224725", rg: "1234567" },
    ]) {
      const preview = previewStudentContract({ ...example, [role]: { ...person, ...documents } });
      assert.deepEqual(preview.pending, []);
    }
    const missing = previewStudentContract({
      ...example,
      [role]: { ...person, cpf: " ", rg: null },
    });
    assert.deepEqual(missing.pending, [
      role === "student" ? "CPF ou RG do aluno" : "CPF ou RG do contratante",
    ]);
  }
});

void test("cada campo pessoal obrigatório bloqueia a geração quando ausente", () => {
  const example = studentContractExamples.EX1;
  for (const role of ["student", "contractingParty"] as const) {
    const person = example[role];
    assert.ok(person);
    for (const field of ["name", "birthDate", "address", "cityState", "phone", "email"]) {
      const preview = previewStudentContract({
        ...example,
        [role]: { ...person, [field]: "   " },
      });
      assert.equal(preview.pending.length, 1, `${role}.${field}`);
      assert.match(
        preview.pending[0] ?? "",
        role === "student" ? /do aluno$/u : /do contratante$/u,
      );
    }
  }
});

void test("não substitui plano ausente por zero nem aceita estágio ou turma provisórios", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX2,
    tuitionInstallmentsCents: [],
    stages: [" "],
    classLabel: " A conferir ",
  });
  assert.deepEqual(preview.pending, [
    "Turma",
    "Conferir estágios",
    "Lançar as mensalidades deste contrato no Financeiro",
  ]);
  const withoutHistory = previewStudentContract({
    ...studentContractExamples.EX3,
    priorMaterialPayments: [],
  });
  assert.deepEqual(withoutHistory.pending, ["Conferir estágios"]);
});

void test("um contrato registrado sem material não fica pendente de estágios", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX3,
    priorMaterialPayments: [],
    withoutMaterial: true,
  });
  assert.deepEqual(preview.pending, []);
  assert.equal(preview.stages, "");
  assert.match(preview.material?.total ?? "", /^R\$\s0,00$/u);
});

void test("o desconto fixo aparece separado do desconto de pontualidade", () => {
  const preview = previewStudentContract({
    ...studentContractExamples.EX3,
    nominalMonthlyCents: 30_000,
    onTimeMonthlyCents: 27_550,
    fixedDiscountCents: 1_000,
  });
  assert.deepEqual([preview.nominalMonthly, preview.onTimeMonthly], ["R$ 300,00", "R$ 275,50"]);
  assert.equal(
    preview.observations.split("\n")[0],
    "Desconto fixo de R$ 10,00 em cada mensalidade, qualquer que seja o dia do pagamento: de R$ 300,00 por R$ 290,00. Com o desconto de pontualidade, de mais R$ 14,50, a mensalidade fica em R$ 275,50.",
  );
  assert.equal(previewStudentContract(studentContractExamples.EX3).priceConditions.length, 0);
});
