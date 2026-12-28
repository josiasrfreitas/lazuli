import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { nearestContractUnits, previewMonthlyContract } from "@lazuli/domain";
import {
  contractBookDueDates,
  createMonthlyContractInputSchema,
  type studentCreateInputSchema,
  type z,
} from "@lazuli/validators";

import { parseDateBR } from "~/lib/masks";
import { formatBRLFromCents } from "~/lib/format";
import { materialCardFeeInput } from "./material-card-fee";

const CENTS_PER_REAL = 100;
const MAX_PERCENT = 100;
/** The longest contract, and the most installments one can have. */
export const MAX_CONTRACT_MONTHS = 120;

export type ContractFields = {
  // Comma-separated UUID draft keeps the shared string-field form interface; commas preserve empty book slots.
  materialBooks?: string;
  materialStageIds: string;
  materialCategory: string;
  materialPayment: string;
  materialInstallments: string;
  materialPriceMode: string;
  materialCustomPrice: string;
  materialCardFeeMode: string;
  materialCardFeePct: string;
  materialTotal: string;
  materialQuoteVersion: string;
  paymentPlan: string;
  installmentCount: string;
  payerMode: string;
  payerName: string;
  payerCpf: string;
  payerRg: string;
  payerPhone: string;
  payerEmail: string;
  studentMode: string;
  studentDraftName: string;
  studentBirthDate: string;
  studentCpf: string;
  studentRg: string;
  studentPhone: string;
  studentEmail: string;
  studentGuardianMode: string;
  studentGuardianName: string;
  studentGuardianCpf: string;
  studentGuardianRg: string;
  studentGuardianPhone: string;
  studentGuardianEmail: string;
  studentId: string;
  studentName: string;
  payerLabel: string;
  payerId: string;
  agreedOn: string;
  endsOn: string;
  firstDueDate: string;
  billingFirstDueDate?: string;
  punctualityDiscountPct: string;
  /** Late terms of this contract; absent, they follow the renewed contract or the school. */
  fixedLateFee?: string;
  interestRatePct?: string;
  monthlyAmount: string;
  enrollmentFee: string;
  materialScholarshipMode: string;
  materialScholarshipPct: string;
  materialScholarshipAgreement: string;
  scholarshipMode: string;
  scholarshipPct: string;
  scholarshipAgreement: string;
};

export const emptyContractFields: ContractFields = {
  materialStageIds: "",
  materialCategory: "",
  materialPayment: "CASH",
  materialInstallments: "6",
  materialPriceMode: "REFERENCE",
  materialCustomPrice: "",
  materialCardFeeMode: "REFERENCE",
  materialCardFeePct: "",
  materialTotal: "",
  materialQuoteVersion: "",
  paymentPlan: "common",
  installmentCount: "",
  payerMode: "existing",
  payerName: "",
  payerCpf: "",
  payerRg: "",
  payerPhone: "",
  payerEmail: "",
  studentMode: "existing",
  studentDraftName: "",
  studentBirthDate: "",
  studentCpf: "",
  studentRg: "",
  studentPhone: "",
  studentEmail: "",
  studentGuardianMode: "",
  studentGuardianName: "",
  studentGuardianCpf: "",
  studentGuardianRg: "",
  studentGuardianPhone: "",
  studentGuardianEmail: "",
  studentId: "",
  studentName: "",
  payerLabel: "",
  payerId: "",
  agreedOn: "",
  endsOn: "",
  firstDueDate: "",
  punctualityDiscountPct: "",
  monthlyAmount: "",
  enrollmentFee: "0",
  materialScholarshipMode: "NONE",
  materialScholarshipPct: "",
  materialScholarshipAgreement: "",
  scholarshipMode: "NONE",
  scholarshipPct: "",
  scholarshipAgreement: "",
};

export function paymentPlanLabel(count: number, uniformAmountCents: number | null): string {
  if (count === 0) return copyPt.noMonthlyInstalments;
  return uniformAmountCents === null
    ? formatMessage(copyPt.formatInstallmentsVariableAmounts, count)
    : `${count} × ${formatBRLFromCents(uniformAmountCents)}`;
}

export function installmentBreakdown(installments: readonly { amountCents: number }[]): string {
  const counts = new Map<number, number>();
  for (const { amountCents } of installments) {
    counts.set(amountCents, (counts.get(amountCents) ?? 0) + 1);
  }
  return Array.from(counts, ([amount, count]) => paymentPlanLabel(count, amount)).join(" + ");
}

export function suggestMonthlyAmount(
  fields: ContractFields,
  input: { tuitionCeilingCents: number; edited: boolean },
): ContractFields {
  if (input.edited) return fields;
  const monthlyAmount = (input.tuitionCeilingCents / CENTS_PER_REAL).toFixed(2);
  return fields.monthlyAmount === monthlyAmount ? fields : { ...fields, monthlyAmount };
}

export function durationFromDates(fields: ContractFields, monthsPerUnit = 1): number {
  const start = parseDateBR(fields.firstDueDate);
  const end = parseDateBR(fields.endsOn);
  return start && end ? nearestContractUnits({ start, end }, monthsPerUnit) : Number.NaN;
}

export function boundedInstallmentInput(value: string): string {
  if (!/^\d+$/.test(value)) return "";
  return String(Math.min(Number(value), MAX_CONTRACT_MONTHS));
}

export function contractPeriodLabel(fields: ContractFields): string {
  const months = durationFromDates(fields);
  if (!Number.isFinite(months)) return copyPt.periodToBeDefined;
  return `${fields.firstDueDate} a ${fields.endsOn} (${months} ${months === 1 ? copyPt.month2 : "meses"})`;
}

function studentInput(fields: ContractFields): object {
  if (fields.studentMode === "existing") return { studentId: fields.studentId };
  const birthDate = parseDateBR(fields.studentBirthDate);
  return {
    newStudent: {
      fullName: fields.studentDraftName,
      birthDate: birthDate ? new Date(`${birthDate}T00:00:00.000Z`) : undefined,
      cpf: fields.studentCpf.trim() || undefined,
      rg: fields.studentRg.trim() || undefined,
      phone: fields.studentPhone.trim() || undefined,
      email: fields.studentEmail.trim() || undefined,
      guardian: guardianInput(fields),
    },
  };
}

function guardianInput(fields: ContractFields): object | undefined {
  if (fields.studentGuardianMode !== "create") return undefined;
  return {
    mode: "create",
    input: {
      fullName: fields.studentGuardianName,
      cpf: fields.studentGuardianCpf.trim() || undefined,
      rg: fields.studentGuardianRg.trim() || undefined,
      phone: fields.studentGuardianPhone.trim() || undefined,
      email: fields.studentGuardianEmail.trim() || undefined,
    },
  };
}

type StoredPayerDocuments = {
  documentType?: string | null | undefined;
  documentNumber?: string | null | undefined;
  additionalRg?: string | null | undefined;
};

/** The stored pair holds the CPF when there is one; the RG then goes beside it. */
export function payerDocumentFields(payer: StoredPayerDocuments): {
  payerCpf: string;
  payerRg: string;
} {
  const cpf = payer.documentType === "CPF" ? (payer.documentNumber ?? "") : "";
  const rg =
    payer.documentType === "RG" ? (payer.documentNumber ?? "") : (payer.additionalRg ?? "");
  return { payerCpf: cpf, payerRg: rg };
}

export function payerDocumentInput(fields: Pick<ContractFields, "payerCpf" | "payerRg">): {
  documentType?: "CPF" | "RG";
  documentNumber?: string;
  additionalRg?: string;
} {
  const cpf = fields.payerCpf.trim();
  const rg = fields.payerRg.trim();
  if (cpf) return { documentType: "CPF", documentNumber: cpf, ...(rg ? { additionalRg: rg } : {}) };
  return rg ? { documentType: "RG", documentNumber: rg } : {};
}

function payerInput(fields: ContractFields): object {
  if (fields.payerMode === "existing") return { payerId: fields.payerId };
  return {
    newPayer: {
      name: fields.payerName,
      ...payerDocumentInput(fields),
      phone: fields.payerPhone.trim() || undefined,
      email: fields.payerEmail.trim() || undefined,
    },
  };
}

/** A term as the contract holds it: without one is not the same as zero. */
export const termPercent = (value: number | null): string =>
  value === null ? copyPt.contractTermsNone : `${value.toLocaleString("pt-BR")}%`;

/** A form that writes the late terms out: there, a blank one means the contract goes without it. */
export const writesLateTerms = (fields: ContractFields): boolean =>
  fields.interestRatePct !== undefined;

export function punctualityInput(fields: ContractFields): {
  punctualityDiscountPct?: number | null;
} {
  const value = fields.punctualityDiscountPct?.trim();
  if (fields.scholarshipMode !== "NONE") return {};
  if (!value) return writesLateTerms(fields) ? { punctualityDiscountPct: null } : {};
  const percent = Number(value.replace(",", "."));
  return {
    punctualityDiscountPct:
      /^\d+(?:[.,]\d{1,4})?$/.test(value) && percent <= MAX_PERCENT ? percent : Number.NaN,
  };
}

/** The on-time discount these terms come to; a contract without the term has none. */
export function agreedPunctualityPct(
  fields: ContractFields,
  offer: { punctualityDiscountPct: number | null },
): number {
  const typed = punctualityInput(fields).punctualityDiscountPct;
  return (typed === undefined ? offer.punctualityDiscountPct : typed) ?? 0;
}

/** What late payment costs, only when this form asks for it. */
function lateTermsInput(fields: ContractFields): {
  fixedLateFeeCents?: number;
  interestRatePctMonthly?: number | null;
} {
  const fee = fields.fixedLateFee?.trim();
  const rate = fields.interestRatePct?.trim();
  return {
    ...(fee
      ? { fixedLateFeeCents: Math.round(Number(fee.replace(",", ".")) * CENTS_PER_REAL) }
      : {}),
    ...(writesLateTerms(fields)
      ? { interestRatePctMonthly: rate ? Number(rate.replace(",", ".")) : null }
      : {}),
  };
}

export function contractInputFromFields(
  ...[fields, command, renewedFromId]: [
    ContractFields,
    string | { commandId: string; newStudent: z.input<typeof studentCreateInputSchema> },
    string?,
  ]
): ReturnType<typeof createMonthlyContractInputSchema.safeParse> {
  const commandId = typeof command === "string" ? command : command.commandId;
  const beneficiary =
    typeof command === "string" ? studentInput(fields) : { newStudent: command.newStudent };
  const parsed = createMonthlyContractInputSchema.safeParse({
    commandId,
    ...(renewedFromId ? { renewedFromId } : {}),
    ...contractMaterialInput(fields),
    ...(fields.paymentPlan === "special" && fields.scholarshipMode !== "FULL"
      ? { installmentCount: Number(fields.installmentCount) }
      : {}),
    ...scholarshipInput(fields),
    ...punctualityInput(fields),
    ...lateTermsInput(fields),
    ...beneficiary,
    ...payerInput(fields),
    agreedOn: parseDateBR(fields.agreedOn),
    startsOn: parseDateBR(fields.firstDueDate),
    endsOn: parseDateBR(fields.endsOn) ?? undefined,
    durationMonths: durationFromDates(fields),
    firstDueDate: parseDateBR(fields.billingFirstDueDate ?? fields.firstDueDate),
    monthlyAmountCents: Math.round(Number(fields.monthlyAmount.replace(",", ".")) * CENTS_PER_REAL),
    ...(fields.enrollmentFee.trim()
      ? {
          enrollmentFeeCents: Math.round(
            Number(fields.enrollmentFee.replace(",", ".")) * CENTS_PER_REAL,
          ),
        }
      : {}),
  });
  return parsed;
}

function contractMaterialInput(fields: ContractFields): object {
  if (fields.materialBooks) {
    const books = JSON.parse(fields.materialBooks) as z.input<
      typeof createMonthlyContractInputSchema
    >["books"];
    return { books };
  }
  if (fields.materialPayment === "NONE") return { books: [] };
  return {
    material: {
      ...scholarshipInput(fields, true),
      ...materialPriceInput(fields),
      ...materialCardFeeInput(fields),
      stageIds: fields.materialStageIds.split(","),
      quoteVersion: fields.materialQuoteVersion,
      category: fields.materialCategory,
      payment: fields.materialPayment,
      installmentCount: materialInstallmentCount(fields),
      expectedTotalCents: fields.materialTotal === "" ? Number.NaN : Number(fields.materialTotal),
    },
  };
}

export function contractPreview(
  fields: ContractFields,
  offer:
    | {
        tuitionCeilingCents: number;
        maximumDiscountPct: number;
        punctualityDiscountPct: number | null;
      }
    | null
    | undefined,
): ReturnType<typeof previewMonthlyContract> | null {
  const parsed = contractInputFromFields(fields, "00000000-0000-4000-8000-000000000001");
  return previewContractInput(parsed, offer);
}

export function previewContractInput(
  parsed: ReturnType<typeof contractInputFromFields>,
  offer: Parameters<typeof contractPreview>[1],
): ReturnType<typeof previewMonthlyContract> | null {
  if (!offer || !parsed.success) return null;
  try {
    return previewMonthlyContract({
      ...offer,
      ...parsed.data,
      bookDueDates: contractBookDueDates(parsed.data),
      punctualityDiscountPct:
        (parsed.data.punctualityDiscountPct === undefined
          ? offer.punctualityDiscountPct
          : parsed.data.punctualityDiscountPct) ?? 0,
    });
  } catch {
    return null;
  }
}

export function materialInstallmentCount(fields: ContractFields): number {
  return fields.materialPayment === "CASH" || fields.materialScholarshipMode === "FULL"
    ? 1
    : Number(fields.materialInstallments);
}

export function materialPriceInput(fields: ContractFields): { priceOverrideCents?: number } {
  return fields.materialPriceMode === "CUSTOM"
    ? {
        priceOverrideCents: fields.materialCustomPrice.trim()
          ? Math.round(Number(fields.materialCustomPrice.replace(",", ".")) * CENTS_PER_REAL)
          : Number.NaN,
      }
    : {};
}

export function scholarshipInput(
  fields: ContractFields,
  material = false,
): { scholarshipPct?: number; scholarshipAgreement?: string } {
  const mode = material ? fields.materialScholarshipMode : fields.scholarshipMode;
  if (mode === "NONE") return {};
  const percent = Number(
    (material ? fields.materialScholarshipPct : fields.scholarshipPct).replace(",", "."),
  );
  return {
    scholarshipPct: scholarshipPercent(mode, percent),
    scholarshipAgreement: material
      ? fields.materialScholarshipAgreement
      : fields.scholarshipAgreement,
  };
}

function scholarshipPercent(mode: string, percent: number): number {
  if (mode === "FULL") return CENTS_PER_REAL;
  return percent > 0 && percent < CENTS_PER_REAL ? percent : Number.NaN;
}
