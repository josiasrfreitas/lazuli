import copyPt from "../../../i18n/pt";
import { contractConfirmation } from "~/features/contracts/contract-confirmation";
import { previewContractInput } from "~/features/contracts/contract-form-model";
import { fieldErrors } from "~/features/contracts/new-contract-state";
import type { EnrollmentDocuments } from "~/features/student-documents/use-enrollment-documents";
import { missingIntakeDocuments } from "./new-student-completion";
import type { EnrollmentNavigation } from "./new-student-navigation";
import type { EnrollmentPersistence } from "./new-student-persistence";
import type { ClassSources, ExistingSources } from "./new-student-sources";
import { validateDados } from "./reducer";
import type { BlockingItem } from "./new-student-state";
import type { EnrollmentContract, EnrollmentFlow, EnrollmentIdentity } from "./new-student-state";
import {
  intakeContract,
  intakePendingItems,
  intakeSaveIssue,
  parseIntakeCommand,
  type IntakePendingItem,
} from "./new-student-save";

type SaveContext = {
  identity: EnrollmentIdentity;
  documents: EnrollmentDocuments;
  flow: EnrollmentFlow;
  contractData: EnrollmentContract;
  classes: ClassSources;
  existing: ExistingSources;
  navigation: EnrollmentNavigation;
  persistence: EnrollmentPersistence;
  existingStudentId: string | undefined;
  today: string;
};
type ParsedContract = ReturnType<typeof intakeContract>;

function contractReady(context: SaveContext, parsedContract: NonNullable<ParsedContract>): boolean {
  const { contract, offer } = context.contractData;
  const preview = previewContractInput(parsedContract, offer.data);
  if (parsedContract.success && preview) return true;
  contract.setErrors(fieldErrors(parsedContract, Boolean(preview)));
  requestAnimationFrame(() =>
    contract.popup.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
  );
  return false;
}

function unconfirmedTerms(
  { contractData: { offer, terms } }: SaveContext,
  parsedContract: ParsedContract,
): ReturnType<typeof contractConfirmation> {
  const confirmation = contractConfirmation(parsedContract, offer.data);
  return confirmation?.key === terms.confirmedKey ? null : confirmation;
}

/** Whether the contract stops the save, after showing what it still needs. */
function contractHolds(
  context: SaveContext,
  {
    parsedContract,
    items,
    closing,
  }: { parsedContract: ParsedContract; items: IntakePendingItem[]; closing: boolean },
): boolean {
  if (!parsedContract) return false;
  const { flow, contractData } = context;
  if (!contractReady(context, parsedContract)) {
    flow.setConfirmation({
      items,
      blocking: [{ label: copyPt.completeTheMandatoryContractData, step: "contract" }],
    });
    return true;
  }
  const unconfirmed = unconfirmedTerms(context, parsedContract);
  if (!unconfirmed) return false;
  // The review shows the values beside the confirmation; any other step leads there.
  if (flow.step === "review" && !closing) contractData.terms.ask(unconfirmed.key);
  else
    flow.setConfirmation({
      items,
      blocking: [{ label: copyPt.confirmTheValuesToFinish, step: "review" }],
    });
  return true;
}

function prepareIntakeSave(
  context: SaveContext,
  {
    withContract,
    parsedContract,
  }: {
    withContract: boolean;
    parsedContract: ParsedContract;
  },
): {
  items: IntakePendingItem[];
  parsed: ReturnType<typeof parseIntakeCommand>;
} {
  const { identity, flow, classes, existing, existingStudentId } = context;
  const items = pendingItemsFor(context, withContract);
  const parsed = parseIntakeCommand({
    existingStudentId,
    fields: identity.state.fields,
    hasGuardian: Boolean(existing.existing.data?.guardian),
    commandId: flow.commandId,
    candidateId: identity.candidateId,
    draftLead: identity.draftLead,
    shared: {
      entryPeriod: identity.entryPeriod,
      stageId: identity.stageId,
      classId: identity.entryPeriod === "CURRENT" ? (classes.selected?.id ?? null) : null,
      planId: identity.entryPeriod === "NEXT" ? (classes.selected?.id ?? null) : null,
      contract: parsedContract?.success ? parsedContract.data : null,
      allowPending: items.length > 0,
    },
  });
  return { items, parsed };
}

export function createRequestSave(
  context: SaveContext,
): (withContract: boolean, closing?: boolean) => boolean {
  return (withContract, closing = false) => {
    if (context.flow.busy.current) return false;
    const { blocking, items } = initialSaveState(context, withContract);
    if (blocking.length > 0) {
      context.flow.setConfirmation({ items, blocking });
      return true;
    }
    const { identity, flow, contractData, existingStudentId, existing } = context;
    const parsedContract = intakeContract({
      withContract,
      existingContract: Boolean(existing.existingContract),
      existingStudentId,
      fields: contractData.contract.fields,
      student: identity.state.fields,
      commandId: contractData.contract.commandId.current,
    });
    if (contractHolds(context, { parsedContract, items, closing })) return true;
    const { parsed } = prepareIntakeSave(context, { withContract, parsedContract });
    if (!parsed.input) {
      if (!closing) flow.setError(parsed.error);
      return false;
    }
    flow.setError("");
    // The last step already showed everything that is pending: there is nothing left to confirm.
    if (flow.step === "review" && withContract && !closing)
      void context.persistence.persist(parsed.input);
    else flow.setConfirmation({ input: parsed.input, items, blocking: [] });
    return true;
  };
}

function initialSaveState(
  context: SaveContext,
  withContract: boolean,
): { blocking: BlockingItem[]; items: IntakePendingItem[] } {
  const studentErrors = validateDados(context.identity.state.fields, context.today);
  const blocking: BlockingItem[] = Object.entries(studentErrors).map(([field, label]) => ({
    label,
    field,
    step: "student",
  }));
  const issue = intakeSaveIssue({
    blockedLead: context.classes.blockedLead,
    entryPeriod: context.identity.entryPeriod,
    selectedId: context.identity.selectedId,
    optionsFetching: context.classes.options.isFetching,
    selected: Boolean(context.classes.selected),
    stageId: context.identity.stageId,
    waitingPlacement: context.classes.waitingPlacement,
  });
  if (
    context.identity.entryPeriod === "CURRENT" &&
    context.classes.selected &&
    !withContract &&
    !context.existing.existingContract
  )
    blocking.push({
      label: copyPt.toJoinClassIncludeActiveContractClassBeDefined,
      step: "contract",
    });
  if (issue)
    blocking.push({ label: issue, step: context.classes.blockedLead ? "student" : "pedagogy" });
  return { blocking, items: pendingItemsFor(context, withContract) };
}

function pendingItemsFor(context: SaveContext, withContract: boolean): IntakePendingItem[] {
  return intakePendingItems({
    selected: Boolean(context.classes.selected),
    entryPeriod: context.identity.entryPeriod,
    existingEnrollment: Boolean(context.existing.existingEnrollment),
    waitingPlacement: context.classes.waitingPlacement,
    withContract,
    existingContract: Boolean(context.existing.existingContract),
    missingDocuments: missingIntakeDocuments({
      documents: context.documents,
      fields: context.identity.state.fields,
      today: context.today,
      existingStudentId: context.existingStudentId,
    }),
  });
}
