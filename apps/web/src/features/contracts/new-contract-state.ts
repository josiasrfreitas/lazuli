"use client";
import copyPt from "../../i18n/pt";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { addCalendarMonths } from "@lazuli/domain";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import {
  contractConfirmation,
  useConfirmedTerms,
  type ConfirmedTerms,
  type ContractConfirmation,
} from "./contract-confirmation";
import type { FormProps, SchoolOffer } from "./contract-form-fields";
import {
  contractInputFromFields,
  durationFromDates,
  emptyContractFields,
  previewContractInput,
  suggestMonthlyAmount,
  type ContractFields,
} from "./contract-form-model";

type Errors = Partial<Record<keyof ContractFields, string>>;
type ParsedInput = ReturnType<typeof contractInputFromFields>;
const CENTS_PER_REAL = 100;
const DEFAULT_CONTRACT_MONTHS = 12;
const FORM_KEYS = new Set<keyof ContractFields>([
  "enrollmentFee",
  "scholarshipPct",
  "scholarshipAgreement",
  "studentId",
  "payerId",
  "agreedOn",
  "endsOn",
  "firstDueDate",
]);
type ContractIssue = { path: (string | number)[]; message: string; code?: string };
const STUDENT_KEYS: Record<string, keyof ContractFields> = {
  fullName: "studentDraftName",
  birthDate: "studentBirthDate",
  cpf: "studentCpf",
  rg: "studentRg",
  documentType: "studentCpf",
  documentNumber: "studentCpf",
  phone: "studentPhone",
  email: "studentEmail",
};
const GUARDIAN_KEYS: Record<string, keyof ContractFields> = {
  fullName: "studentGuardianName",
  cpf: "studentGuardianCpf",
  rg: "studentGuardianRg",
  documentType: "studentGuardianCpf",
  documentNumber: "studentGuardianCpf",
  phone: "studentGuardianPhone",
  email: "studentGuardianEmail",
};
const PAYER_KEYS: Record<string, keyof ContractFields> = {
  name: "payerName",
  documentType: "payerCpf",
  documentNumber: "payerCpf",
  additionalRg: "payerRg",
  phone: "payerPhone",
  email: "payerEmail",
};
const MATERIAL_KEYS: Record<string, keyof ContractFields> = {
  scholarshipPct: "materialScholarshipPct",
  scholarshipAgreement: "materialScholarshipAgreement",
  stageIds: "materialStageIds",
  category: "materialCategory",
  payment: "materialPayment",
  installmentCount: "materialInstallments",
  priceOverrideCents: "materialCustomPrice",
  cardFeeOverridePct: "materialCardFeePct",
};

function assignMaterialIssue(errors: Errors, ...[property, message]: [string, string]): void {
  const key = MATERIAL_KEYS[property] ?? "materialTotal";
  errors[key] = property === "expectedTotalCents" ? copyPt.waitForThePriceOfTheMaterial : message;
}

function assignPayerIssue(errors: Errors, issue: ContractIssue): void {
  const property = String(issue.path[1]);
  errors[PAYER_KEYS[property] ?? "payerName"] =
    property === "documentType" ? copyPt.checkTheCpfOrRgNumber : issue.message;
}

/** The problems of a payer sent as `payer`, by the field of the form that holds each. */
export function payerErrors(issues: readonly ContractIssue[]): Errors {
  const errors: Errors = {};
  for (const issue of issues) if (issue.path[0] === "payer") assignPayerIssue(errors, issue);
  return errors;
}

function assignIssue(errors: Errors, issue: ContractIssue): void {
  if (assignPersonOrMaterialIssue(errors, issue)) return;
  const section = issue.path[0];
  switch (section) {
    case "books": {
      errors.materialBooks = issue.message;
      return;
    }
    case "durationMonths": {
      errors.endsOn = "Informe uma data final posterior ao início, com vigência de até 120 meses.";
      return;
    }
    case "firstDueDate": {
      errors.billingFirstDueDate = issue.message;
      return;
    }
    case "startsOn": {
      errors.firstDueDate = issue.message;
      return;
    }
    case "installmentCount": {
      errors.installmentCount =
        "Informe uma quantidade inteira entre 1 e a duração do contrato em meses.";
      return;
    }
    default: {
      assignStandardIssue(errors, issue);
    }
  }
}

function assignStandardIssue(errors: Errors, issue: ContractIssue): void {
  const name = issue.path[0] as
    | keyof ContractFields
    | "monthlyAmountCents"
    | "enrollmentFeeCents"
    | "fixedLateFeeCents"
    | "interestRatePctMonthly";
  switch (name) {
    case "punctualityDiscountPct": {
      errors.punctualityDiscountPct =
        "Informe um percentual de 0 a 100, com até quatro casas decimais.";
      break;
    }
    case "fixedLateFeeCents": {
      errors.fixedLateFee = issue.message;
      break;
    }
    case "interestRatePctMonthly": {
      errors.interestRatePct = "Informe juros de 0 a 100% ao mês, com até quatro casas decimais.";
      break;
    }
    case "monthlyAmountCents": {
      errors.monthlyAmount = issue.code === "custom" ? issue.message : copyPt.enterAValidMonthlyFee;
      break;
    }
    case "enrollmentFeeCents": {
      errors.enrollmentFee = issue.message;
      break;
    }
    default: {
      if (FORM_KEYS.has(name)) errors[name] = issue.message;
    }
  }
}

function assignPersonOrMaterialIssue(errors: Errors, issue: ContractIssue): boolean {
  const section = issue.path[0];
  switch (section) {
    case "material": {
      assignMaterialIssue(errors, String(issue.path[1]), issue.message);
      return true;
    }
    case "newStudent": {
      assignStudentIssue(errors, issue);
      return true;
    }
    case "newPayer": {
      assignPayerIssue(errors, issue);
      return true;
    }
    default: {
      return false;
    }
  }
}

function assignStudentIssue(errors: Errors, issue: ContractIssue): void {
  const property = String(issue.path[1]);
  if (property === "guardian") {
    errors[GUARDIAN_KEYS[String(issue.path[3])] ?? "studentGuardianName"] = issue.message;
  } else {
    errors[STUDENT_KEYS[property] ?? "studentDraftName"] =
      property === "documentType" ? copyPt.checkTheCpfOrRgNumber : issue.message;
  }
}

export function fieldErrors(parsed: ParsedInput, hasPreview: boolean): Errors {
  const errors: Errors = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) assignIssue(errors, issue);
  }
  if (parsed.success && !hasPreview)
    errors.monthlyAmount = "Confira a mensalidade, a bolsa e a quantidade de parcelas.";
  return errors;
}

function suggestedContractEnd(value: string): string {
  const start = parseDateBR(value);
  return start ? formatDateOnlyBR(addCalendarMonths(start, DEFAULT_CONTRACT_MONTHS)) : "";
}

export type ContractFormState = {
  fields: ContractFields;
  errors: Errors;
  submissionError: string;
  commandId: RefObject<string>;
  popup: RefObject<HTMLDivElement | null>;
  change: (name: keyof ContractFields, value: string) => void;
  setSuggestedMonthlyAmount: (tuitionCeilingCents: number) => void;
  reset: () => void;
  setErrors: (errors: Errors) => void;
  setFieldError: (name: keyof ContractFields, error: string | undefined) => void;
  setSubmissionError: (message: string) => void;
};

function shiftSuggestedDates(
  current: ContractFields,
  { previous, defaultStart }: { previous: string; defaultStart: string },
): boolean {
  return (
    previous !== defaultStart &&
    current.firstDueDate === previous &&
    (!current.endsOn || current.endsOn === suggestedContractEnd(previous))
  );
}

/** Fills what is still empty; what someone typed stays, and so does a first due date once set. */
function suggestedDates(
  current: ContractFields,
  suggestion: { today: string; previous: string; defaultStart: string; suggestFirstDue: boolean },
): ContractFields {
  const { defaultStart } = suggestion;
  const shift = shiftSuggestedDates(current, suggestion);
  const firstDueDate = !current.firstDueDate || shift ? defaultStart : current.firstDueDate;
  const next: ContractFields = {
    ...current,
    agreedOn: current.agreedOn || suggestion.today,
    firstDueDate,
    endsOn: !current.endsOn || shift ? suggestedContractEnd(firstDueDate) : current.endsOn,
  };
  if (suggestion.suggestFirstDue) next.billingFirstDueDate ??= firstDueDate;
  const changed = (["agreedOn", "firstDueDate", "endsOn", "billingFirstDueDate"] as const).some(
    (name) => next[name] !== current[name],
  );
  return changed ? next : current;
}

function useInitialContractDates(
  setFields: Dispatch<SetStateAction<ContractFields>>,
  {
    open,
    suggestedStart,
    suggestFirstDue,
  }: { open: boolean; suggestedStart: string | undefined; suggestFirstDue: boolean },
): void {
  const previousDefault = useRef("");
  useEffect(() => {
    if (!open) return;
    const today = formatDateOnlyBR(toDateOnlySaoPaulo(new Date()));
    const defaultStart = suggestedStart ? formatDateOnlyBR(suggestedStart) : today;
    const previous = previousDefault.current;
    previousDefault.current = defaultStart;
    setFields((current) =>
      suggestedDates(current, { today, previous, defaultStart, suggestFirstDue }),
    );
  }, [open, setFields, suggestedStart, suggestFirstDue]);
}

function useSuggestedMonthlyAmount(
  setFields: Dispatch<SetStateAction<ContractFields>>,
  edited: RefObject<boolean>,
): (tuitionCeilingCents: number) => void {
  return useCallback(
    (tuitionCeilingCents: number): void => {
      setFields((current) =>
        suggestMonthlyAmount(current, { tuitionCeilingCents, edited: edited.current }),
      );
    },
    [setFields, edited],
  );
}

function clearedErrors(
  errors: Errors,
  input: { name: keyof ContractFields; updateEnd: boolean },
): Errors {
  const next = { ...errors };
  delete next[input.name];
  if (input.updateEnd) delete next.endsOn;
  return next;
}

type ContractFormOptions = {
  initialFields?: ContractFields;
  suggestAgreementDate?: boolean;
  suggestedStart?: string | undefined;
  /** Starts the first due date on the first day of the term; later edits to the term leave it. */
  suggestFirstDue?: boolean;
};

export function useContractFormState(
  open: boolean,
  {
    initialFields = emptyContractFields,
    suggestAgreementDate = true,
    suggestedStart,
    suggestFirstDue = false,
  }: ContractFormOptions = {},
): ContractFormState {
  const [fields, setFields] = useState<ContractFields>(initialFields);
  useInitialContractDates(setFields, {
    open: open && suggestAgreementDate,
    suggestedStart,
    suggestFirstDue,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [submissionError, setSubmissionError] = useState("");
  const commandId = useRef(crypto.randomUUID());
  const popup = useRef<HTMLDivElement>(null);
  const endDateEdited = useRef(false);
  const monthlyAmountEdited = useRef(false);
  const change = (name: keyof ContractFields, value: string): void => {
    if (name === "endsOn") endDateEdited.current = true;
    if (name === "monthlyAmount") monthlyAmountEdited.current = true;
    const updateEnd = name === "firstDueDate" && !endDateEdited.current;
    setFields((current) => {
      const next = {
        ...current,
        [name]: value,
        ...(updateEnd ? { endsOn: suggestedContractEnd(value) } : {}),
      };
      if (name === "firstDueDate" || name === "endsOn") {
        const duration = durationFromDates(next);
        if (Number.isInteger(duration) && duration !== durationFromDates(current)) {
          next.paymentPlan = "common";
          next.installmentCount = "";
        }
      }
      return next;
    });
    setErrors((current) => clearedErrors(current, { name, updateEnd }));
    setSubmissionError("");
  };
  const reset = (): void => {
    endDateEdited.current = false;
    monthlyAmountEdited.current = false;
    setFields(initialFields);
    setErrors({});
    setSubmissionError("");
    commandId.current = crypto.randomUUID();
  };
  const setSuggestedMonthlyAmount = useSuggestedMonthlyAmount(setFields, monthlyAmountEdited);
  return {
    fields,
    errors,
    submissionError,
    commandId,
    popup,
    change,
    setSuggestedMonthlyAmount,
    reset,
    setErrors,
    setFieldError: (name, error) => setErrors((current) => ({ ...current, [name]: error })),
    setSubmissionError,
  };
}

function focusFirstInvalid(popup: RefObject<HTMLDivElement | null>): void {
  requestAnimationFrame(() => {
    const invalid = popup.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const control = invalid?.querySelector<HTMLElement>("button, input") ?? invalid;
    control?.focus();
  });
}

/** What the form shows; a renewal offers the terms of the contract it follows, maybe without some. */
export type OfferQuery = Omit<ContractOperation["offer"], "data"> & { data: FormProps["offer"] };

export type ContractOperation = {
  offer: {
    data: SchoolOffer | null | undefined;
    isPending: boolean;
    isError: boolean;
    refetch: () => void;
  };
  confirmation: ContractConfirmation | null;
  terms: ConfirmedTerms;
  pending: boolean;
  close: (next: boolean) => void;
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
};

/** Only an impossible amount is an error; one under the school floor is confirmed at the end. */
export function monthlyAmountError(text: string): string | undefined {
  const value = text.trim();
  const amount = Math.round(Number(value.replace(",", ".")) * CENTS_PER_REAL);
  if (!/^\d+(?:[.,]\d{1,2})?$/u.test(value) || !Number.isSafeInteger(amount) || amount <= 0) {
    return copyPt.enterAValidMonthlyFee;
  }
  return undefined;
}

export function validatePrice(state: ContractFormState): void {
  state.setFieldError("monthlyAmount", monthlyAmountError(state.fields.monthlyAmount));
}

export function useContractOffer(
  open: boolean,
  suggest: (tuitionCeilingCents: number) => void,
): ContractOperation["offer"] {
  const offer = trpc.finance.readContractOffer.useQuery(undefined, { enabled: open });
  const tuitionCeilingCents = offer.data?.tuitionCeilingCents;
  useEffect(() => {
    if (open && tuitionCeilingCents !== undefined) suggest(tuitionCeilingCents);
  }, [open, tuitionCeilingCents, suggest]);
  return offer;
}

type ContractOperationInput = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  state: ContractFormState;
};

export function useContractOperation(input: ContractOperationInput): ContractOperation {
  const { state } = input;
  const offer = useContractOffer(input.open, state.setSuggestedMonthlyAmount);
  const create = trpc.finance.createMonthlyContract.useMutation();
  const submitting = useRef(false);
  const utils = trpc.useUtils();
  const terms = useConfirmedTerms();
  const parsed = contractInputFromFields(state.fields, state.commandId.current);
  const confirmation = contractConfirmation(parsed, offer.data);
  const reset = (): void => {
    state.reset();
    terms.confirm("");
  };
  const close = (next: boolean): void => {
    if (!next && submitting.current) return;
    if (!next) reset();
    input.onOpenChange(next);
  };
  /** Shows what the contract still needs: a valid value, or a confirmation of unusual ones. */
  const ready = (): boolean => {
    const preview = previewContractInput(parsed, offer.data);
    if (!preview) {
      state.setErrors(fieldErrors(parsed, false));
      focusFirstInvalid(state.popup);
      return false;
    }
    if (!confirmation || confirmation.key === terms.confirmedKey) return true;
    terms.ask(confirmation.key);
    return false;
  };
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting.current) return;
    if (!ready() || !parsed.success) return;
    try {
      submitting.current = true;
      await create.mutateAsync(parsed.data);
      void utils.finance.searchContractParties.invalidate();
      void utils.students.invalidate();
      input.onCreated();
      reset();
      input.onOpenChange(false);
    } catch (error) {
      void utils.finance.readMaterialPrice.invalidate();
      state.setSubmissionError(
        error instanceof Error ? error.message : copyPt.unableToCreateContract,
      );
    } finally {
      submitting.current = false;
    }
  };
  return {
    offer,
    confirmation,
    terms,
    pending: create.isPending,
    close,
    submit,
  };
}
