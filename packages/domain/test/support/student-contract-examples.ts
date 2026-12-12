import type { StudentContractPreviewInput } from "../../src/student-contract-preview.js";

const person = {
  name: "Pessoa fictícia",
  phone: "(79) 90000-0001",
  address: "Endereço de exemplo",
  cityState: "Lagarto/SE",
  cpf: "000.000.000-00",
  birthDate: "1985-07-19",
  email: "contratante@example.org",
};

function example(
  books: string[],
  { months, bookInstallments }: { months: number; bookInstallments: number[] },
): StudentContractPreviewInput {
  return {
    student: {
      ...person,
      name: "Aluno fictício",
      phone: "(79) 90000-0002",
      cpf: "111.111.111-11",
      birthDate: "2012-03-20",
      email: "aluno@example.org",
    },
    contractingParty: { ...person, rg: "00.000.000-0" },
    classLabel: "Turma fictícia",
    stages: books,
    enrollmentFeeCents: 0,
    tuitionInstallmentsCents: Array.from({ length: months }, () => 24_000),
    firstTuitionDueDate: "2027-02-05",
    nominalMonthlyCents: 25_000,
    onTimeMonthlyCents: 24_000,
    materialInstallmentsCents: bookInstallments,
    materialOffers: [],
    priorMaterialPayments: [],
    contractualObservations: "",
    imageClause: "included",
    issuedOn: "2026-12-11",
  };
}

const first = example(["FLU1", "FLU2"], { months: 12, bookInstallments: [69_500, 69_500] });
const second = example(["ESS2"], { months: 6, bookInstallments: [69_500] });
export const studentContractExamples = {
  EX1: {
    ...first,
    materialOffers: [
      {
        books: first.stages,
        dueDate: "2027-01-08",
        cashCents: 139_000,
        installmentAmountsCents: Array.from({ length: 12 }, () => 13_600),
      },
    ],
  },
  EX2: {
    ...second,
    materialOffers: [
      {
        books: second.stages,
        dueDate: "2027-01-08",
        cashCents: 69_500,
        installmentAmountsCents: Array.from({ length: 6 }, () => 13_600),
      },
    ],
  },
  EX3: {
    ...example([], { months: 12, bookInstallments: [] }),
    firstTuitionDueDate: "2027-02-28",
    priorMaterialPayments: [{ books: ["TRS1", "TRS2"], paidOn: "2026-01-15" }],
    imageClause: "omitted",
    issuedOn: "2026-12-10",
  },
} satisfies Record<string, StudentContractPreviewInput>;
