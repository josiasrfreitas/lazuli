"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  booksTotal,
  bookView,
  parseBooks,
  suggestedBooks,
  type BookPeriod,
  type ContractBook,
} from "~/features/contracts/book-rows/book-rows-model";
import type { BookCatalog } from "~/features/contracts/book-rows/contract-books";
import {
  contractConfirmation,
  type ContractConfirmation,
} from "~/features/contracts/contract-confirmation";
import type { FormProps } from "~/features/contracts/contract-form-fields";
import type { ContractFields } from "~/features/contracts/contract-form-model";
import { setupTuitionPreview, setupValidation } from "~/features/contracts/contract-setup-model";
import { parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import { intakeContract } from "../new-student-save";
import type { NewStudentFields } from "../reducer";

export type PayerSource = "student" | "guardian" | "other";
export type ContractGroup = "payer" | "term" | "tuition";
export const CONTRACT_GROUPS: readonly ContractGroup[] = ["payer", "term", "tuition"];

type PayerPatch = Pick<
  ContractFields,
  "payerName" | "payerCpf" | "payerRg" | "payerPhone" | "payerEmail"
>;
const EMPTY_PAYER: PayerPatch = {
  payerName: "",
  payerCpf: "",
  payerRg: "",
  payerPhone: "",
  payerEmail: "",
};

/** The person of the first step, as the payer of the contract. */
export function payerFrom(source: "student" | "guardian", student: NewStudentFields): PayerPatch {
  return source === "student"
    ? {
        payerName: student.fullName,
        payerCpf: student.cpf,
        payerRg: student.rg,
        payerPhone: student.phone,
        payerEmail: student.email,
      }
    : {
        payerName: student.guardianName,
        payerCpf: student.guardianCpf,
        payerRg: student.guardianRg,
        payerPhone: student.guardianPhone,
        payerEmail: student.guardianEmail,
      };
}

export type PayerDraft = {
  source: PayerSource;
  /** The copied person was changed by hand: it no longer follows the first step. */
  adjusted: boolean;
  choose: (source: PayerSource) => void;
  adjust: () => void;
};

/** Who pays starts as the responsible adult and follows the first step until someone adjusts it. */
function usePayerDraft(model: EnrollmentModel, open: boolean): PayerDraft {
  const [chosen, setChosen] = useState<PayerSource | null>(null);
  const [adjusted, setAdjusted] = useState(false);
  const { contract, state, minor } = model;
  const source = chosen ?? (minor ? "guardian" : "student");
  const { fields, change } = contract;
  const changeRef = useRef(change);
  changeRef.current = change;
  const follows = open && source !== "other" && !adjusted;
  const person = source === "other" ? EMPTY_PAYER : payerFrom(source, state.fields);
  const wanted = JSON.stringify(person);
  const current = JSON.stringify({
    payerName: fields.payerName,
    payerCpf: fields.payerCpf,
    payerRg: fields.payerRg,
    payerPhone: fields.payerPhone,
    payerEmail: fields.payerEmail,
  });
  const ready = fields.payerMode === "create" && !fields.payerId;
  useEffect(() => {
    if (!follows || (wanted === current && ready)) return;
    writePayer(changeRef.current, JSON.parse(wanted) as PayerPatch);
  }, [follows, wanted, current, ready]);
  return {
    source,
    adjusted,
    choose: (next) => {
      setChosen(next);
      setAdjusted(false);
      if (next === "other") writePayer(change, EMPTY_PAYER);
    },
    adjust: () => setAdjusted(true),
  };
}

export function writePayer(change: FormProps["change"], payer: PayerPatch): void {
  change("payerMode", "create");
  change("payerId", "");
  change("payerLabel", "");
  for (const [name, value] of Object.entries(payer)) change(name as keyof PayerPatch, value);
}

function useBookCatalog(enabled: boolean): BookCatalog {
  const prices = trpc.finance.readMaterialPrice.useQuery(undefined, { enabled });
  const stages = trpc.finance.contractMaterialOptions.useQuery(undefined, { enabled });
  return {
    stages: stages.data ?? [],
    prices: stages.data ? (prices.data ?? null) : null,
    loading: prices.isLoading || stages.isLoading,
    failed: prices.isError || stages.isError,
    retry: () => {
      void prices.refetch();
      void stages.refetch();
    },
  };
}

/** The book of the stage opens the contract, and follows the stage until someone edits the list. */
function useSuggestedBooks(
  model: EnrollmentModel,
  { catalog, open }: { catalog: BookCatalog; open: boolean },
): void {
  const seeded = useRef<string | null>(null);
  const { fields, change } = model.contract;
  const changeRef = useRef(change);
  changeRef.current = change;
  const stored = fields.materialBooks;
  const settled = open && !catalog.loading && !catalog.failed;
  const suggestion = settled ? JSON.stringify(suggestedBooks(model.stageId, catalog)) : null;
  useEffect(() => {
    if (suggestion === null || suggestion === stored) return;
    if (stored !== undefined && stored !== seeded.current) return;
    seeded.current = suggestion;
    changeRef.current("materialBooks", suggestion);
  }, [suggestion, stored]);
}

export type ContractDraft = {
  payer: PayerDraft;
  catalog: BookCatalog;
  books: ContractBook[];
  setBooks: (books: ContractBook[]) => void;
  period: BookPeriod;
  preview: FormProps["preview"];
  /** Values outside the school limits, to confirm before finishing. */
  confirmation: ContractConfirmation | null;
  tuitionCents: number;
  totalCents: number;
  folded: readonly ContractGroup[];
  setFolded: (next: (folded: readonly ContractGroup[]) => readonly ContractGroup[]) => void;
  /** How many times someone tried to move on: what is missing shows from the first one. */
  attempts: number;
  /** What is missing in the contract now, without showing it in the fields. */
  problems: () => string[];
  /** Checks the contract, shows what is missing and says whether the next step can open. */
  attempt: () => boolean;
};

export function useContractDraft(model: EnrollmentModel): ContractDraft {
  const open = (model.step === "contract" || model.step === "review") && !model.existingContract;
  const { fields, change } = model.contract;
  const catalog = useBookCatalog(open);
  useSuggestedBooks(model, { catalog, open });
  const payer = usePayerDraft(model, open);
  const [folded, setFolded] = useState<readonly ContractGroup[]>([]);
  const [attempts, setAttempts] = useState(0);
  const books = parseBooks(fields.materialBooks);
  const preview = setupTuitionPreview({ fields, offer: model.offer.data });
  const tuitionCents = (preview?.installments ?? []).reduce(
    (sum, { amountCents }) => sum + amountCents,
    0,
  );
  const period = bookPeriod(fields);
  useOpenBrokenGroups({ attempts, errors: model.contract.errors, setFolded });
  return {
    payer,
    catalog,
    books,
    setBooks: (next) => change("materialBooks", JSON.stringify(next)),
    period,
    preview,
    confirmation: contractConfirmation(draftInput(model), model.offer.data),
    tuitionCents,
    totalCents: tuitionCents + booksTotal(books, catalog.prices),
    folded,
    setFolded,
    attempts,
    problems: () => [
      ...new Set(Object.values(contractErrors(model, { books, catalog, period })).filter(Boolean)),
    ],
    attempt: () => {
      const errors = contractErrors(model, { books, catalog, period });
      model.contract.setErrors(errors);
      setAttempts((count) => count + 1);
      return Object.values(errors).every((message) => !message);
    },
  };
}

function bookPeriod(fields: ContractFields): BookPeriod {
  return {
    startsOn: parseDateBR(fields.firstDueDate) ?? "",
    endsOn: parseDateBR(fields.endsOn) ?? "",
    firstDueDate: parseDateBR(fields.billingFirstDueDate ?? fields.firstDueDate) ?? "",
  };
}

/** The contract as the registration sends it; none when the student already has one. */
function draftInput(model: EnrollmentModel): ReturnType<typeof intakeContract> {
  const { contract, state, existingStudentId, existingContract } = model;
  return intakeContract({
    withContract: true,
    existingContract: Boolean(existingContract),
    existingStudentId,
    fields: contract.fields,
    student: state.fields,
    commandId: contract.commandId.current,
  });
}

function contractErrors(
  model: EnrollmentModel,
  { books, catalog, period }: Pick<ContractDraft, "books" | "catalog" | "period">,
): FormProps["errors"] {
  const { contract, offer } = model;
  const parsed = draftInput(model);
  const errors = setupValidation({
    fields: { ...contract.fields, studentMode: "create" },
    commandId: contract.commandId.current,
    offer: offer.data,
    parsed: parsed ?? undefined,
  });
  // The student belongs to the first step and is checked when the registration is saved.
  for (const key of Object.keys(errors) as (keyof ContractFields)[])
    if (key.startsWith("student") || key.startsWith("material")) delete errors[key];
  const material = materialError({ books, catalog, period });
  if (material) errors.materialBooks = material;
  return errors;
}

function materialError({
  books,
  catalog,
  period,
}: Pick<ContractDraft, "books" | "catalog" | "period">): string {
  if (catalog.loading) return copyPt.waitForThePriceOfTheMaterial;
  if (catalog.failed) return copyPt.couldNotLoadPrices;
  const { prices } = catalog;
  if (!prices) return "";
  for (const book of books) {
    const view = bookView(book, { prices, period });
    if (view.issue || view.pending) return view.issue || view.pending;
  }
  return "";
}

const TUITION_FIELDS: readonly string[] = [
  "monthlyAmount",
  "installmentCount",
  "punctualityDiscountPct",
  "scholarshipMode",
  "scholarshipPct",
  "scholarshipAgreement",
];
const TERM_FIELDS: readonly string[] = [
  "firstDueDate",
  "endsOn",
  "agreedOn",
  "billingFirstDueDate",
];

export function groupHasError(group: ContractGroup, errors: FormProps["errors"]): boolean {
  return Object.entries(errors).some(([name, message]) => {
    if (!message) return false;
    if (group === "payer") return name.startsWith("payer");
    return (group === "term" ? TERM_FIELDS : TUITION_FIELDS).includes(name);
  });
}

/** A folded group with a problem opens on it, only when someone tries to move on. */
function useOpenBrokenGroups({
  attempts,
  errors,
  setFolded,
}: Pick<ContractDraft, "attempts" | "setFolded"> & { errors: FormProps["errors"] }): void {
  const seen = useRef(attempts);
  useLayoutEffect(() => {
    if (seen.current === attempts) return;
    seen.current = attempts;
    setFolded((current) => current.filter((group) => !groupHasError(group, errors)));
  }, [attempts, errors, setFolded]);
}
