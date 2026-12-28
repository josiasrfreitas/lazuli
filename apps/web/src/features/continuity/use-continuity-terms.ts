"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AddContractMaterialInput, ContinuitySaveInput } from "@lazuli/validators";
import copyPt from "../../i18n/pt";
import { formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { trpc } from "~/lib/trpc";
import {
  contractConfirmation,
  useConfirmedTerms,
  type ConfirmedTerms,
  type ContractConfirmation,
} from "~/features/contracts/contract-confirmation";
import type { ContractFields } from "~/features/contracts/contract-form-model";
import {
  dueOnOrAfter,
  firstContractFields,
  firstContractPeriod,
  initialRenewalFields,
  renewalBooks,
  renewalInput,
  renewalSubmission,
  type ContractOffer,
  type RenewalTerms,
} from "~/features/contracts/contract-renewal-model";
import {
  useContractFormState,
  type ContractFormState,
} from "~/features/contracts/new-contract-state";
import { contractBooks } from "~/features/contracts/semester-books";
import { moveInput, targetStageId, type Continuity } from "./continuity-model";
import type { ClassChoice } from "./use-class-choice";

type Input = {
  data: Continuity;
  choice: ClassChoice;
  terms: RenewalTerms | null;
  offer: ContractOffer | null | undefined;
  onSaved: () => void;
};

export type ContinuityTerms = {
  state: ContractFormState;
  firstDueDate: string;
  changeDueDate: (value: string) => void;
  confirmation: ContractConfirmation | null;
  confirmed: ConfirmedTerms;
  pending: boolean;
  error: string | undefined;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};

/** The renewal already plans every book of its period when the student simply goes up. */
function renewalStages(
  material: RenewalTerms["material"] | null | undefined,
  { target, goesUp }: { target: string | null; goesUp: boolean },
): (string | null)[] {
  const planned = goesUp ? (material?.stageIds ?? []) : [];
  if (planned.length > 0) return planned;
  return [...(material?.carriedBooks ?? []).map((book) => book.stageId), target];
}

/** The books of the stages still ahead that the student does not have yet. */
export function suggestedBookStages({
  data,
  choice,
  terms,
}: Pick<Input, "data" | "choice" | "terms">): string[] {
  // Who only changes class goes on with the same book until another stage is chosen.
  if (choice.kind === "TRANSFER" && !choice.renewing && !choice.room) return [];
  const target = targetStageId(choice.study, choice);
  const material = choice.renewing ? terms?.material : null;
  const next = choice.study?.origin.nextStageId ?? null;
  const stages = renewalStages(material, { target, goesUp: target === null || target === next });
  return [...new Set(stages)].flatMap((id) => (id && !data.ownedStageIds.includes(id) ? [id] : []));
}

/** Follows the class while nobody touched the books; a list someone edited stays as it is. */
function useSuggestedBooks(
  state: ContractFormState,
  { terms, stages }: { terms: RenewalTerms | null; stages: string[] },
): void {
  const { change, fields } = state;
  const suggestion = stages.join(",");
  const applied = useRef(suggestion);
  useEffect(() => {
    if (applied.current === suggestion) return;
    const current = contractBooks(fields.materialBooks)
      .map((book) => book.stageId ?? "")
      .join(",");
    if (current === applied.current)
      change("materialBooks", renewalBooks(terms, suggestion.split(",").filter(Boolean)));
    applied.current = suggestion;
  }, [change, fields.materialBooks, suggestion, terms]);
}

/** A first contract follows the first class until someone types another period. */
function useFirstContractStart(
  { fields, change }: ContractFormState,
  { from, first, setDue }: { from: string; first: boolean; setDue: (value: string) => void },
): void {
  const applied = useRef(from);
  useEffect(() => {
    if (!first || applied.current === from) return;
    const previous = firstContractPeriod(applied.current);
    applied.current = from;
    if (fields.firstDueDate !== previous.firstDueDate || fields.endsOn !== previous.endsOn) return;
    const period = firstContractPeriod(from);
    change("firstDueDate", period.firstDueDate);
    change("endsOn", period.endsOn);
    setDue(period.firstDueDate);
  }, [change, fields.endsOn, fields.firstDueDate, first, from, setDue]);
}

/** The usual due day after the class starts, for books charged on the contract that stays. */
function materialDueDate(choice: ClassChoice, terms: RenewalTerms | null): string {
  return terms ? dueOnOrAfter(choice.from, terms.dueDay) : choice.from;
}

type Parts =
  | { status: "INVALID"; errors: ContractFormState["errors"] }
  | { status: "CONFIRM"; key: string }
  | { status: "EMPTY" }
  | { status: "READY"; values: ContinuitySaveInput };

type MaterialDraft = {
  fields: ContractFields;
  /** Null when no contract runs to receive the books. */
  contractId: string | null;
  firstDueDate: string;
  commandFor: (stageId: string) => string;
};

function materialLines({
  fields,
  contractId,
  firstDueDate,
  commandFor,
}: MaterialDraft): AddContractMaterialInput[] | null {
  if (!contractId) return [];
  const books = contractBooks(fields.materialBooks);
  const lines = books.flatMap(({ stageId, acquisition }) =>
    stageId && acquisition
      ? [{ commandId: commandFor(stageId), contractId, firstDueDate, material: acquisition }]
      : [],
  );
  return lines.length === books.length ? lines : null;
}

function contractParts(
  result: ReturnType<typeof renewalSubmission>,
  base: Omit<ContinuitySaveInput, "contract" | "materials">,
): Parts {
  if (result.status === "INVALID") return result;
  if (result.status === "INVALID_DUE_DATE")
    return { status: "INVALID", errors: { firstDueDate: copyPt.enterAValidFirstDueDate } };
  if (result.status === "CONFIRM") return { status: "CONFIRM", key: result.confirmation.key };
  return { status: "READY", values: { ...base, contract: result.values } };
}

function materialParts(
  base: Omit<ContinuitySaveInput, "contract" | "materials">,
  draft: MaterialDraft,
): Parts {
  const materials = materialLines(draft);
  if (!materials) return { status: "INVALID", errors: { materialBooks: copyPt.chargeToReview } };
  if (!base.move && materials.length === 0) return { status: "EMPTY" };
  return { status: "READY", values: { ...base, materials } };
}

export function useContinuityTerms({
  data,
  choice,
  terms,
  offer,
  onSaved,
}: Input): ContinuityTerms {
  const stages = suggestedBookStages({ data, choice, terms });
  const [initialFields] = useState<ContractFields>(() => ({
    ...(terms
      ? initialRenewalFields(terms)
      : firstContractFields({ student: data.student, offer, startsOn: choice.from })),
    materialBooks: renewalBooks(terms, stages),
  }));
  const state = useContractFormState(true, { initialFields, suggestAgreementDate: false });
  const [due, setDue] = useState(() => initialDue(initialFields, terms));
  useSuggestedBooks(state, { terms, stages });
  useFirstContractStart(state, { from: choice.from, first: !terms, setDue });
  const confirmed = useConfirmedTerms();
  const [notice, setNotice] = useState<string>();
  const lineCommands = useRef(new Map<string, string>());
  const utils = trpc.useUtils();
  const save = trpc.continuity.save.useMutation({
    onSuccess: () => {
      // Close first: the renewed contract would restart this conversation from the new terms.
      onSaved();
      // One decision with many views: the record, the board, the class and the finance.
      void utils.invalidate();
    },
  });
  const draft = offer && {
    data: { id: terms?.id, dueDay: terms?.dueDay, offer },
    fields: state.fields,
    commandId: state.commandId.current,
    firstDueDate: due,
  };
  const materialDue = materialDueDate(choice, terms);

  const parts = (): Parts => {
    const move = moveInput(choice.study, choice);
    const base = { studentId: data.student.id, ...(move ? { move } : {}) };
    if (choice.renewing && draft)
      return contractParts(renewalSubmission(draft, confirmed.confirmedKey), base);
    return materialParts(base, {
      fields: state.fields,
      contractId: choice.situation?.materialId ?? null,
      firstDueDate: materialDue,
      commandFor: (stageId) => {
        const known = lineCommands.current.get(stageId) ?? crypto.randomUUID();
        lineCommands.current.set(stageId, known);
        return known;
      },
    });
  };
  return {
    state,
    firstDueDate: choice.renewing ? due : formatDateOnlyBR(materialDue),
    changeDueDate: (value) => setDue(maskDateBR(value)),
    confirmation:
      choice.renewing && draft ? contractConfirmation(renewalInput(draft), draft.data.offer) : null,
    confirmed,
    pending: save.isPending,
    error: notice ?? save.error?.message,
    submit: (event) => {
      event.preventDefault();
      if (save.isPending) return;
      const result = parts();
      setNotice(result.status === "EMPTY" ? copyPt.continuityNothingToSave : undefined);
      if (result.status === "CONFIRM") confirmed.ask(result.key);
      if (result.status === "INVALID") state.setErrors(result.errors);
      if (result.status === "READY") save.mutate(result.values);
    },
  };
}

function initialDue(fields: ContractFields, terms: RenewalTerms | null): string {
  const start = parseDateBR(fields.firstDueDate);
  return terms && start ? formatDateOnlyBR(dueOnOrAfter(start, terms.dueDay)) : fields.firstDueDate;
}
