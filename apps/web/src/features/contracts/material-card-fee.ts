import copyPt from "../../i18n/pt";
import type { ContractFields } from "./contract-form-model";

const MAX_PERCENT = 100;
const PERCENT_DECIMAL_PLACES = 4;

export function materialCardFeeInput(fields: ContractFields): { cardFeeOverridePct?: number } {
  if (
    fields.materialPayment !== "INSTALLMENTS" ||
    fields.materialScholarshipMode === "FULL" ||
    fields.materialCardFeeMode !== "CUSTOM"
  )
    return {};
  return {
    cardFeeOverridePct: fields.materialCardFeePct.trim()
      ? Number(fields.materialCardFeePct.replace(",", "."))
      : Number.NaN,
  };
}

export function selectedMaterialCardFee(
  fields: ContractFields,
  rates: Record<string, number> | undefined,
): number | undefined {
  if (fields.materialPayment !== "INSTALLMENTS" || fields.materialScholarshipMode === "FULL")
    return 0;
  return (
    materialCardFeeInput(fields).cardFeeOverridePct ??
    rates?.[String(Number(fields.materialInstallments))]
  );
}

export function materialCardFeeError(
  fields: ContractFields,
  rates: Record<string, number> | undefined,
): string {
  if (fields.materialPayment !== "INSTALLMENTS" || fields.materialScholarshipMode === "FULL")
    return "";
  const rate = selectedMaterialCardFee(fields, rates);
  if (rate === undefined)
    return rates ? copyPt.pleaseEnterRatePurchaseOrRegisterDefaultRateSettings : "";
  if (!Number.isFinite(rate) || rate < 0 || rate >= MAX_PERCENT)
    return copyPt.enterRateFrom0PercentLessThan100Percent;
  if (Number(rate.toFixed(PERCENT_DECIMAL_PLACES)) !== rate)
    return copyPt.useUpToFourDecimalPlacesInTheFee;
  return "";
}

export function materialCardFeeLabel(rate: number): string {
  return `${rate.toLocaleString("pt-BR", { maximumFractionDigits: PERCENT_DECIMAL_PLACES })}%`;
}
