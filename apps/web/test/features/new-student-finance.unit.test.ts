import assert from "node:assert/strict";
import { completionErrorMessage } from "../../src/features/students/new-student/finance-model.js";
import { it } from "node:test";
import { emptyContractFields } from "../../src/features/contracts/contract-form-model.js";
import {
  contractFieldsWithStudent,
  studentContractInput,
  studentContractPreview,
} from "../../src/features/students/new-student/finance-model.js";
import { initialNewStudentState } from "../../src/features/students/new-student/reducer.js";

const COMMAND = "00000000-0000-4000-8000-000000000011";
const student = {
  ...initialNewStudentState.fields,
  fullName: " Ana Souza ",
  birthDate: "15/03/2010",
  rg: "12.345.678-X",
  phone: "(11) 91234-5678",
  email: "ana@example.com",
  guardianRg: "1234567",
  guardianName: "Maria Souza",
  guardianPhone: "(11) 99999-8888",
  guardianEmail: "maria@example.com",
};
const fields = {
  ...emptyContractFields,
  payerMode: "create",
  payerName: "Maria Souza",
  payerRg: "1234567",
  payerPhone: "11999998888",
  agreedOn: "15/03/2026",
  firstDueDate: "31/03/2026",
  endsOn: "31/03/2027",
  monthlyAmount: "250,00",
  materialStageIds: "00000000-0000-4000-8000-000000000004",
  materialCategory: "ADULT",
  materialTotal: "73440",
  materialQuoteVersion: "a".repeat(64),
};
const offer = { tuitionCeilingCents: 25_000, maximumDiscountPct: 20, punctualityDiscountPct: 0 };

void it("submits the full student draft without requiring a persisted beneficiary", () => {
  const result = studentContractInput({ fields, student, commandId: COMMAND });
  assert.equal(result.success, true);
  assert.equal(result.data?.studentId, undefined);
  assert.equal(result.data?.commandId, COMMAND);
  assert.deepEqual(result.data?.newStudent, {
    fullName: "Ana Souza",
    birthDate: new Date("2010-03-15T00:00:00.000Z"),
    cpf: undefined,
    rg: "12.345.678-X",
    phone: "(11) 91234-5678",
    email: "ana@example.com",
    guardian: {
      mode: "create",
      input: {
        cpf: undefined,
        birthDate: undefined,
        rg: "1234567",
        fullName: "Maria Souza",
        phone: "(11) 99999-8888",
        email: "maria@example.com",
      },
    },
  });
});

void it("adapts the student and guardian draft to the existing payer controls without changing payer data", () => {
  const adapted = contractFieldsWithStudent(fields, student);
  assert.equal(adapted.studentMode, "create");
  assert.equal(adapted.studentId, "");
  assert.equal(adapted.studentDraftName, " Ana Souza ");
  assert.equal(adapted.studentCpf, "");
  assert.equal(adapted.studentRg, "12.345.678-X");
  assert.equal(adapted.studentPhone, "(11) 91234-5678");
  assert.equal(adapted.studentEmail, "ana@example.com");
  assert.equal(adapted.studentGuardianMode, "create");
  assert.equal(adapted.studentGuardianName, "Maria Souza");
  assert.equal(adapted.studentGuardianPhone, "(11) 99999-8888");
  assert.equal(adapted.studentGuardianEmail, "maria@example.com");
  assert.equal(adapted.payerName, fields.payerName);
  const noGuardian = contractFieldsWithStudent(fields, { ...student, guardianName: " " });
  assert.equal(noGuardian.studentGuardianMode, "");
});

void it("preserves principal and remainder in the read-only special-plan preview", () => {
  const special = {
    ...fields,
    endsOn: "31/07/2026",
    paymentPlan: "special",
    installmentCount: "3",
  };
  const preview = studentContractPreview({ fields: special, student, offer });
  assert.equal(preview?.principalAmountCents, 100_000);
  assert.equal(preview?.endsOn, "2026-07-31");
  assert.deepEqual(
    preview?.installments.map((row) => row.amountCents),
    [33333, 33333, 33334],
  );
  const longer = { ...special, installmentCount: "5" };
  assert.deepEqual(
    studentContractPreview({ fields: longer, student, offer })?.warnings.map((row) => row.code),
    ["INSTALLMENTS_EXCEED_DURATION"],
  );
  assert.equal(studentContractPreview({ fields: special, student, offer: null }), null);
  assert.equal(special.installmentCount, "3");
});

void it("reuses a selected payer and excludes the inactive new-payer draft", () => {
  const result = studentContractInput({
    fields: { ...fields, payerMode: "existing", payerId: COMMAND, payerName: "" },
    student,
    commandId: COMMAND,
  });
  assert.equal(result.success, true);
  assert.equal(result.data?.payerId, COMMAND);
  assert.equal(result.data?.newPayer, undefined);
});

void it("keeps unexpected completion failures actionable without showing server internals", () => {
  const internal = completionErrorMessage({
    message: "Invalid prisma.student.update() invocation",
    data: { code: "INTERNAL_SERVER_ERROR" },
  });
  const network = completionErrorMessage({ message: "Failed to fetch", data: undefined });
  assert.equal(
    internal,
    "Não foi possível concluir o cadastro. Seus dados foram mantidos; tente novamente.",
  );
  assert.equal(network, internal);
});

void it("preserves the server's actionable financial rejection", () => {
  assert.equal(
    completionErrorMessage({
      message: "Confira a mensalidade e a quantidade de parcelas autorizadas.",
      data: { code: "BAD_REQUEST" },
    }),
    "Confira a mensalidade e a quantidade de parcelas autorizadas.",
  );
});

void it("enrolls a new student for one year with a charge for each book", () => {
  const stageIds = [fields.materialStageIds, "00000000-0000-4000-8000-000000000005"];
  const books = stageIds.map((stageId) => ({
    stageId,
    acquisitionSemester: null,
    acquisition: {
      stageIds: [stageId],
      category: "ADULT",
      payment: "CASH",
      installmentCount: 1,
      quoteVersion: fields.materialQuoteVersion,
      expectedTotalCents: 73440,
      schedule: [{ externalInstallments: 1 }],
    },
  }));
  const result = studentContractInput({
    fields: { ...fields, materialBooks: JSON.stringify(books) },
    student,
    commandId: COMMAND,
  });
  assert.deepEqual(result.data?.books, books);
  assert.equal(result.data?.material, undefined);
  assert.equal(result.data?.durationMonths, 12);
});
