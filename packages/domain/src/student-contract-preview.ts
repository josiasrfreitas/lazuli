type ContractParty = {
  name: string | null;
  phone: string | null;
  address: string | null;
  cityState: string | null;
  cpf: string | null;
  rg?: string | null;
  birthDate: string | null;
  email: string | null;
};

type MaterialOffer = {
  books: readonly string[];
  dueDate: string;
  cashCents: number;
  installmentAmountsCents: readonly number[];
};

export type StudentContractPreviewInput = {
  student: ContractParty;
  contractingParty: (ContractParty & { rg: string | null }) | null;
  classLabel: string | null;
  stages: readonly string[];
  enrollmentFeeCents: number | null;
  /** Customer-facing agreed prices in installment order, before settlement. */
  tuitionInstallmentsCents: readonly number[] | null;
  firstTuitionDueDate: string | null;
  nominalMonthlyCents: number | null;
  onTimeMonthlyCents: number | null;
  /** An empty list denotes confirmed zero charge. Null denotes unknown terms. */
  materialInstallmentsCents: readonly number[] | null;
  /** The contract was agreed with no book at all, so there is no stage to review. */
  withoutMaterial?: boolean | undefined;
  materialOffers: readonly MaterialOffer[];
  priorMaterialPayments: readonly { books: readonly string[]; paidOn: string }[];
  contractualObservations: string;
  imageClause: "included" | "omitted" | null;
  issuedOn: string | null;
  /** Conditions actually applied by the financial system to this agreement. */
  financialRules?: {
    interestPctMonthly: number | null;
    cancellationFeePct: number | null;
    discountIncludesDueDate: boolean | null;
    lateFeePct: number | null;
    correctionIndex: string | null;
  };
};

const CENTS_PER_REAL = 100;
const HEX_RADIX = 16;
/** Values printed in the Fisk draft clauses. */
const PRINTED_NOMINAL_MONTHLY_CENTS = 25_000;
const PRINTED_CANCELLATION_FEE_PCT = 20;
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fullDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" });

type PaymentTerms = { total: string; payment: string };
type PartyFields = ContractParty & { rg: string | null };

export type StudentContractPreview = {
  student: PartyFields;
  contractingParty: PartyFields | null;
  classLabel: string | null;
  stages: string;
  enrollmentFee: string | null;
  tuition: PaymentTerms | null;
  material: PaymentTerms | null;
  firstTuitionDueDate: string | null;
  nominalMonthly: string | null;
  onTimeMonthly: string | null;
  clauseReview: string[];
  materialConditions: string[];
  observations: string;
  imageClause: StudentContractPreviewInput["imageClause"];
  issuedOn: string | null;
  pending: string[];
};

function money(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Valor em centavos inválido.");
  return currency.format(cents / CENTS_PER_REAL).replaceAll("\u00A0", " ");
}

function civilDate(value: string, long = false): string {
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().split("T")[0] !== value) {
    throw new Error("Data civil inválida.");
  }
  return long ? fullDate.format(date) : value.split("-").toReversed().join("/");
}

function paymentTerms(amounts: readonly number[] | null): PaymentTerms | null {
  if (!amounts) return null;
  const groups: { count: number; cents: number }[] = [];
  let total = 0;
  for (const cents of amounts) {
    money(cents);
    total += cents;
    const last = groups.at(-1);
    if (last && last.cents === cents) last.count++;
    else groups.push({ count: 1, cents });
  }
  return {
    total: money(total),
    payment:
      groups.map(({ count, cents }) => `${count} × ${money(cents)}`).join(" + ") || "0 × R$ 0,00",
  };
}

function absent(value: string | null): boolean {
  return !value?.trim() || /^a conferir$/iu.test(value.trim());
}

function optionalDate(value: string | null, long = false): string | null {
  return value && !absent(value) ? civilDate(value, long) : null;
}

function partyFields(party: ContractParty): PartyFields {
  return {
    name: party.name,
    phone: party.phone,
    address: party.address,
    cityState: party.cityState,
    cpf: absent(party.cpf) ? null : party.cpf,
    rg: absent(party.rg ?? null) ? null : (party.rg ?? null),
    email: party.email,
    birthDate: optionalDate(party.birthDate),
  };
}

type FinancialRules = NonNullable<StudentContractPreviewInput["financialRules"]>;

/** Terms printed in the Fisk draft; any other agreed value must be reviewed by hand. */
const PRINTED_TERMS: readonly {
  matches: (input: StudentContractPreviewInput, rules: Partial<FinancialRules>) => boolean;
  review: string;
}[] = [
  {
    matches: (input) => input.nominalMonthlyCents === PRINTED_NOMINAL_MONTHLY_CENTS,
    review: "Conferir o valor nominal de R$ 250,00 da cláusula II, §3º.",
  },
  {
    matches: (_input, rules) => rules.interestPctMonthly === 1,
    review: "Conferir juros de 1% ao mês.",
  },
  {
    matches: (_input, rules) => rules.cancellationFeePct === PRINTED_CANCELLATION_FEE_PCT,
    review: "Conferir rescisão de 20%.",
  },
  {
    matches: (_input, rules) => rules.discountIncludesDueDate === false,
    review: "Conferir desconto antes do vencimento e no próprio dia.",
  },
  {
    matches: (_input, rules) => rules.lateFeePct === 2,
    review: "Conferir multa moratória de 2%.",
  },
  {
    matches: (_input, rules) => rules.correctionIndex?.toUpperCase() === "IPC",
    review: "Conferir correção pelo IPC.",
  },
];

function clauseReview(input: StudentContractPreviewInput): string[] {
  const rules = input.financialRules ?? {};
  return PRINTED_TERMS.filter((term) => !term.matches(input, rules)).map((term) => term.review);
}

const PARTY_FIELDS: readonly [keyof ContractParty, string][] = [
  ["name", "Nome"],
  ["phone", "Telefone"],
  ["email", "E-mail"],
  ["address", "Endereço"],
  ["cityState", "Cidade/UF"],
  ["birthDate", "Nascimento"],
];

function isMissing(field: string | number | null | undefined): boolean {
  return field === null || field === undefined || (typeof field === "string" && absent(field));
}

function missingPartyFields(person: ContractParty, role: string): string[] {
  const missing = PARTY_FIELDS.filter(([key]) => isMissing(person[key])).map(
    ([, label]) => `${label} do ${role}`,
  );
  if (isMissing(person.cpf) && isMissing(person.rg)) missing.push(`CPF ou RG do ${role}`);
  return missing;
}

function missingContractingParty(input: StudentContractPreviewInput): string[] {
  const party = input.contractingParty;
  return party ? missingPartyFields(party, "contratante") : ["Confirmar contratante"];
}

function stagesNeedReview(input: StudentContractPreviewInput): boolean {
  if (input.withoutMaterial && input.stages.length === 0) return false;
  // EX3 records previously paid books without a new material purchase.
  const alreadyPaid =
    input.materialInstallmentsCents?.length === 0 &&
    input.priorMaterialPayments.length > 0 &&
    input.materialOffers.length === 0;
  return (input.stages.length === 0 && !alreadyPaid) || input.stages.some(absent);
}

export function missingStudentContractFields(input: StudentContractPreviewInput): string[] {
  const checks: [boolean, string][] = [
    [isMissing(input.classLabel), "Turma"],
    [stagesNeedReview(input), "Conferir estágios"],
    [!input.tuitionInstallmentsCents?.length, "Conferir parcelas do curso"],
    [!input.materialInstallmentsCents, "Conferir parcelas do material"],
    [isMissing(input.enrollmentFeeCents), "Valor da (re)matrícula"],
    [isMissing(input.firstTuitionDueDate), "Vencimento do curso"],
    [isMissing(input.nominalMonthlyCents), "Mensalidade nominal"],
    [isMissing(input.onTimeMonthlyCents), "Mensalidade com pontualidade"],
    [isMissing(input.imageClause), "Conferir variante da cláusula de imagem e voz"],
    [isMissing(input.issuedOn), "Data de emissão"],
  ];
  return [
    ...missingContractingParty(input),
    ...missingPartyFields(input.student, "aluno"),
    ...checks.filter(([pending]) => pending).map(([, label]) => label),
  ];
}

function materialConditions(input: StudentContractPreviewInput): string[] {
  const conditions = input.materialOffers.map((offer) => {
    const terms = paymentTerms(offer.installmentAmountsCents);
    if (
      offer.books.length === 0 ||
      offer.books.some(absent) ||
      offer.installmentAmountsCents.length === 0 ||
      !terms
    ) {
      throw new Error("Confira os livros e o parcelamento da oferta.");
    }
    return `Material ${offer.books.join(" / ")} até ${civilDate(offer.dueDate)}: ${money(offer.cashCents)} à vista ou em até ${terms.payment}.`;
  });
  for (const previous of input.priorMaterialPayments) {
    if (previous.books.length === 0 || previous.books.some(absent)) {
      throw new Error("Confira os livros do pagamento anterior.");
    }
    conditions.push(
      `Material ${previous.books.join(" / ")} já pago em ${civilDate(previous.paidOn)}.`,
    );
  }
  return conditions;
}

function optionalMoney(cents: number | null): string | null {
  return cents === null ? null : money(cents);
}

/** Read-only projection of one contract into the fields of the Fisk draft. */
export function previewStudentContract(input: StudentContractPreviewInput): StudentContractPreview {
  const tuition = input.tuitionInstallmentsCents?.length
    ? paymentTerms(input.tuitionInstallmentsCents)
    : null;
  const conditions = materialConditions(input);
  const party = input.contractingParty;
  return {
    student: partyFields(input.student),
    contractingParty: party && partyFields(party),
    classLabel: input.classLabel,
    stages: input.stages.join(" / "),
    enrollmentFee: optionalMoney(input.enrollmentFeeCents),
    tuition,
    material: paymentTerms(input.materialInstallmentsCents),
    firstTuitionDueDate: optionalDate(input.firstTuitionDueDate),
    nominalMonthly: optionalMoney(input.nominalMonthlyCents),
    onTimeMonthly: optionalMoney(input.onTimeMonthlyCents),
    clauseReview: clauseReview(input),
    materialConditions: conditions,
    observations: [...conditions, input.contractualObservations].filter(Boolean).join("\n"),
    imageClause: input.imageClause,
    issuedOn: optionalDate(input.issuedOn, true),
    pending: missingStudentContractFields(input),
  };
}

/** Compare exactly the displayed projection without sending a second copy of the personal data. */
export async function contractPreviewFingerprint(
  input: StudentContractPreviewInput,
): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(previewStudentContract(input)));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(HEX_RADIX).padStart(2, "0"),
  ).join("");
}
