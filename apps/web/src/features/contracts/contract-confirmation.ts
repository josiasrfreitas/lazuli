"use client";
import { useState } from "react";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { formatBRLFromCents } from "~/lib/format";
import {
  installmentBreakdown,
  previewContractInput,
  type contractInputFromFields,
} from "./contract-form-model";

/** Unusual terms, and the sentence naming the values the person agrees to. */
export type ContractConfirmation = {
  /** Changes with the warnings or the values, so an earlier confirmation stops counting. */
  key: string;
  warnings: string[];
  limits: string;
  statement: string;
};

/** The school limits never refuse a contract: every way to create one asks for this instead. */
export function contractConfirmation(
  parsed: ReturnType<typeof contractInputFromFields> | null,
  offer: Parameters<typeof previewContractInput>[1],
): ContractConfirmation | null {
  const preview = parsed && previewContractInput(parsed, offer);
  if (!parsed?.success || !offer || !preview || preview.warnings.length === 0) return null;
  const monthly = formatBRLFromCents(parsed.data.monthlyAmountCents);
  const warnings = preview.warnings.map((warning) => warning.message);
  const statement =
    preview.installments.length === 0
      ? formatMessage(copyPt.formatConfirmContractFullScholarship, monthly)
      : formatMessage(
          copyPt.formatConfirmContractValues,
          monthly,
          installmentBreakdown(preview.installments),
          formatBRLFromCents(preview.principalAmountCents),
        );
  return {
    key: [...warnings, statement].join(" "),
    warnings,
    limits: formatMessage(
      copyPt.formatMinimumTuitionAndReference,
      formatBRLFromCents(preview.floorCents),
      formatBRLFromCents(offer.tuitionCeilingCents),
    ),
    statement,
  };
}

export type ConfirmedTerms = {
  /** The confirmation the person accepted; any other one is still to be confirmed. */
  confirmedKey: string;
  /** The last confirmation someone tried to finish without, and how many times. */
  asked: { key: string; times: number };
  confirm: (key: string) => void;
  ask: (key: string) => void;
};

export function useConfirmedTerms(): ConfirmedTerms {
  const [confirmedKey, setConfirmedKey] = useState("");
  const [asked, setAsked] = useState({ key: "", times: 0 });
  return {
    confirmedKey,
    asked,
    confirm: (key) => {
      setConfirmedKey(key);
      setAsked(({ times }) => ({ key: "", times }));
    },
    ask: (key) => setAsked(({ times }) => ({ key, times: times + 1 })),
  };
}
