import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { RouterInputs } from "@lazuli/api";
import { addCalendarMonths } from "@lazuli/domain";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { parseDateBR } from "~/lib/masks";
import type { SearchSelectOption } from "@lazuli/ui";
import type { IntakePendingItem } from "./new-student-save";
import { useConfirmedTerms, type ConfirmedTerms } from "~/features/contracts/contract-confirmation";
import { useContractFormState, useContractOffer } from "~/features/contracts/new-contract-state";
import type { LeadRegistration } from "~/features/admissions/lead-capture-dialog";
import { useDiscardScope } from "~/features/shared/use-discard-scope";
import { initialNewStudentState, newStudentReducer } from "./reducer";
import type { IntakeStep } from "./new-student-dialog";

type Format = "IN_PERSON" | "ONLINE";
type ScheduleType = "REGULAR" | "PERSONALIZED" | "VIP";
export type EntryPeriod = "CURRENT" | "NEXT";
export type IntakeInput =
  | RouterInputs["students"]["enrollNew"]
  | RouterInputs["students"]["resumeIntake"];
export type BlockingItem = { label: string; step: IntakeStep; field?: string };
type Confirmation = {
  input?: IntakeInput;
  items: IntakePendingItem[];
  blocking: BlockingItem[];
} | null;

export type EnrollmentIdentity = {
  addressPending: boolean;
  setAddressPending: Dispatch<SetStateAction<boolean>>;
  state: ReturnType<typeof newStudentReducer>;
  dispatch: Dispatch<Parameters<typeof newStudentReducer>[1]>;
  candidateId: string | null;
  setCandidateId: Dispatch<SetStateAction<string | null>>;
  stageId: string | null;
  setStageId: Dispatch<SetStateAction<string | null>>;
  format: Format;
  setFormat: Dispatch<SetStateAction<Format>>;
  scheduleType: ScheduleType;
  setScheduleType: Dispatch<SetStateAction<ScheduleType>>;
  entryPeriod: EntryPeriod;
  setEntryPeriod: Dispatch<SetStateAction<EntryPeriod>>;
  teacherSelection: SearchSelectOption | null;
  setTeacherSelection: Dispatch<SetStateAction<SearchSelectOption | null>>;
  selectedId: string;
  setSelectedId: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  draftLead: LeadRegistration | null;
  setDraftLead: Dispatch<SetStateAction<LeadRegistration | null>>;
  prefilled: RefObject<string | null>;
  popup: RefObject<HTMLDivElement | null>;
};

export function useEnrollmentIdentity(initialCandidateId: string | undefined): EnrollmentIdentity {
  const [addressPending, setAddressPending] = useState(false);
  const [state, dispatch] = useReducer(newStudentReducer, initialNewStudentState);
  const [candidateId, setCandidateId] = useState<string | null>(initialCandidateId ?? null);
  const [stageId, setStageId] = useState<string | null>(null);
  const [format, setFormat] = useState<Format>("IN_PERSON");
  const [scheduleType, setScheduleType] = useState<ScheduleType>("PERSONALIZED");
  const [entryPeriod, setEntryPeriod] = useState<EntryPeriod>("CURRENT");
  const [teacherSelection, setTeacherSelection] = useState<SearchSelectOption | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [draftLead, setDraftLead] = useState<LeadRegistration | null>(null);
  const prefilled = useRef<string | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  return {
    addressPending,
    setAddressPending,
    state,
    dispatch,
    candidateId,
    setCandidateId,
    stageId,
    setStageId,
    format,
    setFormat,
    scheduleType,
    setScheduleType,
    entryPeriod,
    setEntryPeriod,
    teacherSelection,
    setTeacherSelection,
    selectedId,
    setSelectedId,
    search,
    setSearch,
    draftLead,
    setDraftLead,
    prefilled,
    popup,
  };
}

export type EnrollmentFlow = {
  error: string;
  setError: Dispatch<SetStateAction<string>>;
  capturingLead: boolean;
  setCapturingLead: Dispatch<SetStateAction<boolean>>;
  step: IntakeStep;
  setStep: Dispatch<SetStateAction<IntakeStep>>;
  visitedContract: boolean;
  setVisitedContract: Dispatch<SetStateAction<boolean>>;
  confirmation: Confirmation;
  setConfirmation: Dispatch<SetStateAction<Confirmation>>;
  dirty: boolean;
  setDirty: Dispatch<SetStateAction<boolean>>;
  discarding: boolean;
  setDiscarding: Dispatch<SetStateAction<boolean>>;
  commandId: string;
  busy: RefObject<boolean>;
  /** Ties what was typed in every step to this registration when it is closed. */
  discardScope: string;
};

export function useEnrollmentFlow(initialStep: IntakeStep = "student"): EnrollmentFlow {
  const [error, setError] = useState("");
  const [capturingLead, setCapturingLead] = useState(false);
  const [step, setStep] = useState<IntakeStep>(initialStep);
  const [visitedContract, setVisitedContract] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [dirty, setDirty] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [commandId] = useState(() => crypto.randomUUID());
  const busy = useRef(false);
  const discardScope = useDiscardScope();
  return {
    error,
    setError,
    capturingLead,
    setCapturingLead,
    step,
    setStep,
    visitedContract,
    setVisitedContract,
    confirmation,
    setConfirmation,
    dirty,
    setDirty,
    discarding,
    setDiscarding,
    commandId,
    busy,
    discardScope,
  };
}

export type EnrollmentContract = {
  contract: ReturnType<typeof useContractFormState>;
  offer: ReturnType<typeof useContractOffer>;
  /** What the person already agreed to outside the school limits. */
  terms: ConfirmedTerms;
};

/**
 * The first charge falls a month after enrollment, never before the contract starts. It follows the
 * suggested start, which may arrive late. A term staff type leaves it where it is.
 */
export function useDefaultFirstDueDate(
  open: boolean,
  {
    fields,
    change,
    suggestedStart,
  }: Pick<ReturnType<typeof useContractFormState>, "fields" | "change"> & {
    suggestedStart: string | undefined;
  },
): void {
  const start = parseDateBR(fields.firstDueDate);
  const current = fields.billingFirstDueDate;
  const suggested = useRef<string | undefined>(undefined);
  useEffect(() => {
    const today = toDateOnlySaoPaulo(new Date());
    if (!open || start !== (suggestedStart ?? today) || current !== suggested.current) return;
    const nextMonth = addCalendarMonths(today, 1);
    const next = formatDateOnlyBR(nextMonth > start ? nextMonth : start);
    suggested.current = next;
    if (current !== next) change("billingFirstDueDate", next);
  }, [open, current, start, suggestedStart, change]);
}

export function useEnrollmentContract(
  flow: EnrollmentFlow,
  contractStart: string | undefined,
): EnrollmentContract {
  // The review still shows and saves the contract, so it stays open there.
  const contractOpen = flow.step === "contract" || flow.step === "review";
  const contractState = useContractFormState(contractOpen, {
    suggestedStart: contractStart,
  });
  const contract = {
    ...contractState,
    change: (...args: Parameters<typeof contractState.change>): void => {
      flow.setDirty(true);
      contractState.change(...args);
    },
  };
  useDefaultFirstDueDate(contractOpen, { ...contractState, suggestedStart: contractStart });
  const offer = useContractOffer(contractOpen, contract.setSuggestedMonthlyAmount);
  return { contract, offer, terms: useConfirmedTerms() };
}
