import copyPt from "../../i18n/pt";
import { previewMonthlyContract, priceAfterDiscountCents } from "@lazuli/domain";
import { parseDateBR } from "~/lib/masks";
import type { FormProps } from "./contract-form-fields";
import {
  contractInputFromFields,
  durationFromDates,
  installmentBreakdown,
  punctualityInput,
  scholarshipInput,
  type ContractFields,
} from "./contract-form-model";
import { fieldErrors, monthlyAmountError } from "./new-contract-state";

export const setupSteps = ["parties", "tuition", "material", "review"] as const;
export type SetupStep = (typeof setupSteps)[number];
export type SetupErrors = FormProps["errors"];
export const MAX_CONTRACT_MONTHS = 120;
const PERCENT_DIVISOR = 100;

export const setupTitles: Record<SetupStep, string> = {
  parties: copyPt.guardianAndTerm,
  tuition: copyPt.tuitionPayments,
  material: copyPt.educationalMaterial,
  review: copyPt.checkContract,
};

export function stepForField(name: string): SetupStep {
  if (name.startsWith("material")) return "material";
  if (
    name.startsWith("scholarship") ||
    [
      "punctualityDiscountPct",
      "monthlyAmount",
      "enrollmentFee",
      "paymentPlan",
      "installmentCount",
    ].includes(name)
  )
    return "tuition";
  return "parties";
}

function priceError(
  fields: ContractFields,
  { offer, advisoryLimits }: { offer: FormProps["offer"]; advisoryLimits: boolean | undefined },
): string | undefined {
  return monthlyAmountError(fields.monthlyAmount, advisoryLimits ? null : offer);
}

/** Tuition stays visible while unrelated party or material fields are incomplete. */
export function setupTuitionPreview({
  fields,
  offer,
  billingFirstDueDate,
  advisoryLimits,
}: {
  fields: ContractFields;
  offer: FormProps["offer"];
  billingFirstDueDate?: string | undefined;
  advisoryLimits?: boolean | undefined;
}): FormProps["preview"] {
  const start = parseDateBR(fields.firstDueDate);
  const due = billingFirstDueDate ?? parseDateBR(fields.billingFirstDueDate ?? fields.firstDueDate);
  const duration = durationFromDates(fields);
  if (!offer || !start || !due || !validDuration(duration)) return null;
  if (priceError(fields, { offer, advisoryLimits })) return null;
  try {
    return previewMonthlyContract({
      ...offer,
      ...punctualityInput(fields),
      startsOn: start,
      endsOn: parseDateBR(fields.endsOn) ?? undefined,
      firstDueDate: due,
      durationMonths: duration,
      monthlyAmountCents: Math.round(
        Number(fields.monthlyAmount.replace(",", ".")) * PERCENT_DIVISOR,
      ),
      ...scholarshipInput(fields),
      ...paymentPlanInput(fields),
    });
  } catch {
    return null;
  }
}

function paymentPlanInput(fields: ContractFields): { installmentCount?: number } {
  return fields.paymentPlan === "special" && fields.scholarshipMode !== "FULL"
    ? { installmentCount: Number(fields.installmentCount) }
    : {};
}

function validDuration(duration: number): boolean {
  return Number.isInteger(duration) && duration >= 1 && duration <= MAX_CONTRACT_MONTHS;
}

export function setupPlanLabel(preview: FormProps["preview"]): string {
  if (!preview) return copyPt.valuesToBeDefined;
  if (preview.installments.length === 0) return copyPt.fullScholarship;
  return installmentBreakdown(preview.installments);
}

export function onTimePlanLabel({
  fields,
  offer,
  preview,
}: Pick<FormProps, "fields" | "offer" | "preview">): string | null {
  if (!offer || !preview || fields.scholarshipMode !== "NONE") return null;
  const rate = punctualityInput(fields).punctualityDiscountPct ?? offer.punctualityDiscountPct;
  return installmentBreakdown(
    preview.installments.map(({ amountCents }) => ({
      amountCents: priceAfterDiscountCents(amountCents, rate),
    })),
  );
}

export function setupValidation({
  fields,
  commandId,
  offer,
  parsed,
  advisoryLimits,
}: {
  fields: ContractFields;
  commandId: string;
  offer: FormProps["offer"];
  parsed?: ReturnType<typeof contractInputFromFields> | undefined;
  /** Leaves the price floor and the term length to a confirmation. */
  advisoryLimits?: boolean | undefined;
}): SetupErrors {
  const errors = fieldErrors(parsed ?? contractInputFromFields(fields, commandId), true);
  validatePartyFields(fields, errors);
  validateTuitionFields(fields, { offer, errors, advisoryLimits });
  validateMaterialFields(fields, errors);
  return errors;
}

function validatePartyFields(fields: ContractFields, errors: SetupErrors): void {
  if (fields.studentMode === "existing" && !fields.studentId)
    errors.studentId = "Selecione o aluno.";
  if (fields.payerMode === "existing" && !fields.payerId)
    errors.payerId = "Selecione o responsável financeiro.";
  if (!parseDateBR(fields.agreedOn)) errors.agreedOn = "Informe a data do acordo.";
  if (!parseDateBR(fields.firstDueDate)) errors.firstDueDate = "Informe o início do contrato.";
  if (!parseDateBR(fields.billingFirstDueDate ?? fields.firstDueDate))
    errors.billingFirstDueDate = "Informe o primeiro vencimento.";
}

function validateTuitionFields(
  fields: ContractFields,
  {
    offer,
    errors,
    advisoryLimits,
  }: { offer: FormProps["offer"]; errors: SetupErrors; advisoryLimits: boolean | undefined },
): void {
  const monthlyError = priceError(fields, { offer, advisoryLimits });
  if (monthlyError) errors.monthlyAmount = monthlyError;
  const duration = durationFromDates(fields);
  validateInstallmentCount(fields, {
    limit: advisoryLimits ? MAX_CONTRACT_MONTHS : duration,
    errors,
  });
  if (fields.scholarshipMode !== "NONE" && !fields.scholarshipAgreement.trim()) {
    errors.scholarshipAgreement = "Descreva o acordo da bolsa.";
  }
  const hasTuitionError = Object.keys(errors).some((key) => stepForField(key) === "tuition");
  if (
    offer &&
    !hasTuitionError &&
    validDuration(duration) &&
    !setupTuitionPreview({ fields, offer, advisoryLimits })
  )
    errors.monthlyAmount = "Confira a mensalidade, a bolsa e a quantidade de parcelas.";
}

function validateInstallmentCount(
  fields: ContractFields,
  { limit, errors }: { limit: number; errors: SetupErrors },
): void {
  if (fields.paymentPlan !== "special" || fields.scholarshipMode === "FULL") return;
  const count = Number(fields.installmentCount);
  if (!Number.isInteger(count) || count < 1 || count > limit)
    errors.installmentCount =
      limit === MAX_CONTRACT_MONTHS
        ? `Informe de 1 a ${MAX_CONTRACT_MONTHS} parcelas.`
        : "Informe de 1 até o número de meses do contrato.";
}

function validateMaterialFields(fields: ContractFields, errors: SetupErrors): void {
  if (fields.materialBooks || fields.materialPayment === "NONE") return;
  if (fields.materialStageIds.split(",").some((id) => !id)) {
    errors.materialStageIds = "Selecione o livro ou remova a linha vazia.";
  }
  if (!fields.materialCategory) errors.materialCategory = "Escolha a tabela de preços.";
  validateMaterialTotal(fields, errors);
  if (fields.materialScholarshipMode !== "NONE" && !fields.materialScholarshipAgreement.trim()) {
    errors.materialScholarshipAgreement = "Informe o motivo da bolsa do material.";
  }
}

function validateMaterialTotal(fields: ContractFields, errors: SetupErrors): void {
  if (errors.materialCardFeePct) {
    delete errors.materialTotal;
    return;
  }
  if (!fields.materialQuoteVersion || !fields.materialTotal) {
    errors.materialTotal = "Confira os livros e os valores do material antes de continuar.";
  }
}

export function firstInvalidStep(errors: SetupErrors): SetupStep | undefined {
  return setupSteps.find((step) =>
    Object.entries(errors).some(([key, value]) => value && stepForField(key) === step),
  );
}
