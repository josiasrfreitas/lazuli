"use client";
import { useState } from "react";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { contractBookDueDates } from "@lazuli/validators";
import { formatBRLFromCents, formatDateOnlyBR } from "~/lib/format";
import {
  installmentBreakdown,
  previewContractInput,
  type contractInputFromFields,
} from "./contract-form-model";

/** Unusual terms, and the sentence naming the values the person agrees to. */
export type ContractConfirmation = {
  /** Changes with the warnings, the values or the dates, so an earlier confirmation stops counting. */
  key: string;
  warnings: string[];
  /** The school limits; null when only a date is unusual. */
  limits: string | null;
  statement: string;
};

type Preview = NonNullable<ReturnType<typeof previewContractInput>>;

/** The school limits never refuse a contract: every way to create one asks for this instead. */
export function contractConfirmation(
  parsed: ReturnType<typeof contractInputFromFields> | null,
  offer: Parameters<typeof previewContractInput>[1],
): ContractConfirmation | null {
  const preview = parsed && previewContractInput(parsed, offer);
  if (!parsed?.success || !offer || !preview || preview.warnings.length === 0) return null;
  const { startsOn, firstDueDate, monthlyAmountCents } = parsed.data;
  const term = { startsOn, endsOn: preview.endsOn };
  const books = contractBookDueDates(parsed.data);
  const aboutValues = preview.warnings.some((warning) => warning.code !== "BOOK_DUE_OUTSIDE_TERM");
  const warnings = preview.warnings.map((warning) => warning.message);
  const statement = [
    ...(aboutValues ? [valuesStatement(preview, monthlyAmountCents)] : []),
    ...booksStatement(books, term),
  ].join(" ");
  return {
    key: [...warnings, statement, startsOn, preview.endsOn, firstDueDate, ...books].join(" "),
    warnings,
    limits: aboutValues
      ? formatMessage(
          copyPt.formatMinimumTuitionAndReference,
          formatBRLFromCents(preview.floorCents),
          formatBRLFromCents(offer.tuitionCeilingCents),
        )
      : null,
    statement,
  };
}

function valuesStatement(preview: Preview, monthlyAmountCents: number): string {
  const monthly = formatBRLFromCents(monthlyAmountCents);
  return preview.installments.length === 0
    ? formatMessage(copyPt.formatConfirmContractFullScholarship, monthly)
    : formatMessage(
        copyPt.formatConfirmContractValues,
        monthly,
        installmentBreakdown(preview.installments),
        formatBRLFromCents(preview.principalAmountCents),
      );
}

const dateList = new Intl.ListFormat("pt-BR");

/** A book out of the term is confirmed by its own dates; the tuition has nothing to do with it. */
function booksStatement(
  dueDates: string[],
  { startsOn, endsOn }: { startsOn: string; endsOn: string },
): string[] {
  const outside = new Set(dueDates.filter((due) => due < startsOn || due > endsOn));
  if (outside.size === 0) return [];
  return [
    formatMessage(
      copyPt.formatConfirmBookDueOutsideTheTerm,
      dateList.format([...outside].toSorted().map((due) => formatDateOnlyBR(due))),
      formatDateOnlyBR(startsOn),
      formatDateOnlyBR(endsOn),
    ),
  ];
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
