"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useState, type FormEvent, type ReactElement } from "react";
import { Button, FormSection } from "@lazuli/ui";
import {
  exitRiskReasonLabels,
  formationCaseFormSchema,
  type FormationCaseFormInput,
} from "@lazuli/validators";
import { NarrativeField, TaskDialog, useValidation } from "~/features/shared/task-form";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { SelectControl, TextControl } from "~/features/classes/form-controls";
import { Choices, dateOnly } from "~/features/class-formation/shared";
import { riskKey, riskName, type OpenRisk } from "./risk-names";
import styles from "./forms.module.css";
import { useStaffAccess } from "~/lib/staff-access-context";

type Kind = FormationCaseFormInput["kind"];
type Props = {
  id: string;
  semesterId: string;
  description: string;
  version?: number;
  financeHref?: string;
  hasRequest?: boolean;
  hasRisk?: boolean;
  hasBlock?: boolean;
  /** The open risks on the screen, with the period of each. */
  risks?: OpenRisk[];
  mode: "teacher" | "signal" | "intervention";
  /** Which record to start from, when it is not the first of its mode. */
  initialKind?: Kind;
  onClose: () => void;
  onSaved: () => Promise<void>;
};
const narratives: Record<Kind, [string, string]> = {
  RISK: [copyPt.whatMotivatedTheSignaling, copyPt.eGNoLongerParticipatingActivitiesLastLessons],
  BLOCK: [
    copyPt.whatsToStopTheContinuityOfTheClass,
    copyPt.forExampleTheNewWorkingHoursCoincideWithLessons,
  ],
  SCHEDULE_RISK: [
    copyPt.whatCanRequireAScheduleChange,
    copyPt.exampleStudentStartsNewShiftNextMonth,
  ],
  CHANGE_REQUEST: [copyPt.studentReport, copyPt.whatWasDiscussedAboutTheExchange],
  RETRACT_REQUEST: [copyPt.whatsChanged, copyPt.describeWhyTheStudentWithdrewTheRequest],
  UNBLOCK: [copyPt.howWasTheImpedimentSolved, copyPt.exampleFamilyHasManagedSetTime],
  CONTACT: [copyPt.whoAndHowWasTheAttempt, copyPt.iCalledTheStudentManager],
  HANDOFF: [copyPt.reasonForReferral, copyPt.forExampleTheFamilyAskedToReviewTheTuition],
  REVIEW: [copyPt.whatSupportsThisAssessment, copyPt.exampleFamilyHasConfirmedTheyCanKeepDeal],
  AGREEMENT: [copyPt.whatWasNegotiated, copyPt.exampleFamilyCombinedReductionInstallments],
  NOTE: [copyPt.teamObservation, copyPt.describeWhatNeedsToBeRecorded],
};

function kindOptions(
  props: Pick<Props, "mode" | "hasBlock" | "hasRequest" | "hasRisk">,
  finance: boolean,
): Partial<Record<Kind, string>> {
  const options: Partial<Record<Kind, string>> =
    props.mode === "signal"
      ? {
          RISK: copyPt.dropoutRisk,
          SCHEDULE_RISK: copyPt.timeChangeRisk,
          ...(props.hasBlock ? { UNBLOCK: copyPt.solveDeficiency } : {}),
        }
      : {
          CONTACT: copyPt.contact,
          HANDOFF: copyPt.referral2,
          // A negotiation must point at the student's contract or renewal.
          ...(finance ? { AGREEMENT: copyPt.negotiation } : {}),
          ...(props.hasRisk ? { REVIEW: copyPt.reassessmentOfRisk } : {}),
          CHANGE_REQUEST: copyPt.exchangeRequest,
          ...(props.hasRequest ? { RETRACT_REQUEST: copyPt.withdrawRequest } : {}),
          NOTE: copyPt.note,
        };
  return options;
}

export function CaseForm(props: Props): ReactElement {
  const validation = useValidation();
  const saved = async (): Promise<void> => {
    await props.onSaved();
    props.onClose();
  };
  const staff = trpc.semesterOrganization.recordCase.useMutation({ onSuccess: saved });
  const teacher = trpc.teacherWorkspace.signalFormationRisk.useMutation({ onSuccess: saved });
  const pending = staff.isPending || teacher.isPending;
  const title = {
    teacher: copyPt.signalExitRisk,
    signal: copyPt.signalExitRisk,
    intervention: copyPt.registerIntervention,
  }[props.mode];
  return (
    <TaskDialog
      title={title}
      compactHeader
      actionSize="sm"
      description={props.description}
      formId="formation-case"
      firstField={props.mode === "teacher" ? "riskReason" : "case-kind"}
      submitLabel="Registrar"
      onClose={props.onClose}
      pending={pending}
      bodyRef={validation.body}
      error={staff.error?.message ?? teacher.error?.message}
    >
      <CaseEntryForm
        {...props}
        pending={pending}
        validation={validation}
        onSave={(input) => {
          if (input.kind === "RISK" && props.mode === "teacher") teacher.mutate(input);
          else staff.mutate(input);
        }}
      />
    </TaskDialog>
  );
}

type EntryProps = Pick<
  Props,
  | "mode"
  | "id"
  | "semesterId"
  | "version"
  | "hasBlock"
  | "hasRequest"
  | "hasRisk"
  | "risks"
  | "financeHref"
  | "initialKind"
> & {
  pending: boolean;
  validation: ReturnType<typeof useValidation>;
  onSave: (input: FormationCaseFormInput) => void;
};
const emptyDraft = {
  narrative: "",
  outcome: "",
  nextOwner: "",
  riskReason: "",
  verbalReport: "",
  reassessment: "",
  risks: "",
  reference: "",
};
type Draft = typeof emptyDraft;
type DraftField = keyof Draft;
type FieldBinding = {
  name: DraftField;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
};
type FieldsProps = {
  kind: Kind;
  field: (name: DraftField) => FieldBinding;
  risks: OpenRisk[] | undefined;
};
const EVERY_RISK = "every";
/** One open risk is the one resolved; among several, somebody has to say which. */
function resolvedRisks({ reassessment, risks }: Draft, open: OpenRisk[]): object {
  if (reassessment !== "RESOLVED" || open.length === 0) return {};
  const every = open.length === 1 || risks === EVERY_RISK;
  return {
    risks: open.filter((risk) => every || riskKey(risk) === risks).map(({ id }) => id),
  };
}
function financialReference(
  value: string,
): { type: string | undefined; id: string | undefined } | undefined {
  if (!value) return undefined;
  const [type, id] = value.split(":");
  return { type, id };
}

function caseInput(values: {
  kind: Kind;
  draft: Draft;
  id: string;
  semesterId: string;
  eventId: string;
  version: number | undefined;
  risks: OpenRisk[] | undefined;
}): object {
  const { kind, draft, version, risks = [], ...base } = values;
  const shared = { ...base, kind, narrative: draft.narrative };
  return { ...shared, ...eventDetails(kind, { draft, version, risks }) };
}

function eventDetails(
  kind: Kind,
  { draft, version, risks }: { draft: Draft; version: number | undefined; risks: OpenRisk[] },
): object {
  switch (kind) {
    case "RISK": {
      return riskDetails(draft);
    }
    case "REVIEW": {
      return { version, reassessment: draft.reassessment, ...resolvedRisks(draft, risks) };
    }
    case "CHANGE_REQUEST": {
      return { version, outcome: draft.outcome };
    }
    case "SCHEDULE_RISK":
    case "RETRACT_REQUEST":
    case "BLOCK":
    case "UNBLOCK": {
      return { version };
    }
    default: {
      return interventionDetails(kind, draft);
    }
  }
}

function riskDetails(draft: Draft): object {
  return {
    riskReason: draft.riskReason || undefined,
    verbalReport: draft.verbalReport ? draft.verbalReport === "yes" : undefined,
  };
}

function interventionDetails(
  kind: "CONTACT" | "HANDOFF" | "AGREEMENT" | "NOTE",
  draft: Draft,
): object {
  if (kind === "CONTACT") return { outcome: draft.outcome };
  if (kind === "NOTE") return {};
  const reference = financialReference(draft.reference);
  if (kind === "HANDOFF") return { outcome: draft.outcome, nextOwner: draft.nextOwner, reference };
  return { reference };
}

function FinanceLink({ href }: { href: string }): ReactElement {
  return (
    <Button
      size="sm"
      variant="link"
      nativeButton={false}
      render={
        <Link
          href={href}
          target="_blank"
          rel="noopener"
          aria-label={copyPt.openFinancialInAnotherTab}
        />
      }
    >
      {copyPt.openFinancial} <ArrowUpRight />
    </Button>
  );
}

export function CaseEntryForm(props: EntryProps): ReactElement {
  const [kind, setKind] = useState<Kind>(
    props.initialKind ?? (props.mode === "intervention" ? "CONTACT" : "RISK"),
  );
  const [drafts, setDrafts] = useState<Partial<Record<Kind, Draft>>>({});
  const [eventId] = useState(() => crypto.randomUUID());
  const draft = drafts[kind] ?? emptyDraft;
  const finance = useStaffAccess().can("contracts-receivables");
  const options = kindOptions(props, finance);
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (props.pending) return;
    const base = { id: props.id, semesterId: props.semesterId, eventId };
    const input = props.validation.validate(
      formationCaseFormSchema,
      caseInput({ kind, draft, risks: props.risks, ...base, version: props.version }),
    );
    if (input) props.onSave(input);
  }
  function field(name: DraftField): FieldBinding {
    return {
      name,
      value: draft[name],
      error: props.validation.errors[name],
      onChange: (value) => {
        setDrafts((previous) => ({
          ...previous,
          [kind]: { ...(previous[kind] ?? emptyDraft), [name]: value },
        }));
        props.validation.clear(name);
      },
    };
  }
  function chooseKind(next: string): void {
    setKind(next as Kind);
    for (const fieldName of Object.keys(props.validation.errors)) props.validation.clear(fieldName);
  }
  return (
    <form id="formation-case" className={styles.form} noValidate onSubmit={submit}>
      {props.mode !== "teacher" && (
        <SelectControl
          name="case-kind"
          label={copyPt.registrationType}
          value={kind}
          choices={Object.entries(options).map(([value, label]) => ({ value, label }))}
          onChange={chooseKind}
        />
      )}
      <FormSection title={props.mode === "teacher" ? copyPt.flag : options[kind]}>
        <EventFields kind={kind} field={field} risks={props.risks} />
        {finance && (kind === "HANDOFF" || kind === "AGREEMENT") && (
          <div className="grid justify-items-start gap-2">
            <FinanceChoice id={props.id} required={kind === "AGREEMENT"} {...field("reference")} />
            {props.financeHref && <FinanceLink href={props.financeHref} />}
          </div>
        )}
      </FormSection>
    </form>
  );
}

function EventFields({ kind, field, risks }: FieldsProps): ReactElement {
  const [label, placeholder] = narratives[kind];
  return (
    <>
      {kind === "RISK" && <RiskEventFields field={field} />}
      {kind === "CHANGE_REQUEST" && (
        <Choices
          {...field("outcome")}
          label={copyPt.reasonForTheExchange}
          options={{
            Horário: copyPt.timeSlot2,
            Modalidade: copyPt.format2,
            Adaptação: copyPt.adaptation,
          }}
        />
      )}
      {kind === "REVIEW" && <ReviewFields field={field} risks={risks} />}
      <NarrativeField {...field("narrative")} label={label} placeholder={placeholder} />
      {kind === "HANDOFF" && (
        <TextControl
          {...field("nextOwner")}
          label={copyPt.whosTakingTheNextStep}
          placeholder={copyPt.nameOfPersonOrTeam}
        />
      )}
      {(kind === "CONTACT" || kind === "HANDOFF") && (
        <NarrativeField
          {...field("outcome")}
          rows={2}
          label={kind === "CONTACT" ? copyPt.resultOfTheAttempt : copyPt.nextCombinedStep}
          placeholder={
            kind === "CONTACT"
              ? copyPt.eGUnansweredCall
              : copyPt.exampleFinancialCompanyReturnsFamilyFriday
          }
        />
      )}
    </>
  );
}

function ReviewFields({ field, risks = [] }: Omit<FieldsProps, "kind">): ReactElement {
  const several = risks.length > 1;
  return (
    <>
      <Choices
        {...field("reassessment")}
        label={copyPt.howsTheExitRisk}
        options={{
          CONTINUES: copyPt.continues,
          CHANGED: copyPt.changed,
          RESOLVED: copyPt.resolved,
        }}
        error={field("reassessment").error && copyPt.selectTheRiskStatus}
      />
      {!several && risks.map((risk) => <p key={riskKey(risk)}>{riskName(risk)}</p>)}
      {several && field("reassessment").value === "RESOLVED" && (
        <Choices
          {...field("risks")}
          label={copyPt.renewalWhichRisk}
          options={{
            ...Object.fromEntries(risks.map((risk) => [riskKey(risk), riskName(risk)])),
            [EVERY_RISK]: copyPt.allMasculine,
          }}
          error={field("risks").error && copyPt.renewalChooseRisk}
        />
      )}
    </>
  );
}

function RiskEventFields({ field }: Pick<FieldsProps, "field">): ReactElement {
  return (
    <>
      <SelectControl
        {...field("riskReason")}
        value={field("riskReason").value || "unknown"}
        onChange={(value) => field("riskReason").onChange(value === "unknown" ? "" : value)}
        label={copyPt.reasonForExitRisk}
        choices={[
          { value: "unknown", label: copyPt.notYetIdentified },
          ...Object.entries(exitRiskReasonLabels).map(([value, label]) => ({ value, label })),
        ]}
      />
      <Choices
        {...field("verbalReport")}
        label={copyPt.didTheStudentOrFamilyTalkAboutLeaving}
        options={{ yes: copyPt.yes, no: copyPt.no }}
      />
    </>
  );
}

function FinanceChoice({
  id,
  value,
  required,
  error,
  onChange,
}: {
  id: string;
  required: boolean;
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  const records = trpc.semesterOrganization.caseFinance.useQuery(
    { id },
    { refetchOnWindowFocus: "always" },
  );
  if (records.isPending) return <p role="status">{copyPt.lookingForNegotiations}</p>;
  if (records.isError)
    return (
      <Button type="button" size="sm" variant="link" onClick={() => void records.refetch()}>
        {copyPt.tryLoadingNegotiations}
      </Button>
    );
  if (records.data.agreements.length === 0 && records.data.renewals.length === 0)
    return <EmptyFinance required={required} error={error} />;
  const choices = [
    ...(required ? [] : [{ value: "none", label: copyPt.noFinancialLink }]),
    ...records.data.agreements.map((item) => ({
      value: `renegotiation:${item.id}`,
      label: formatMessage(
        copyPt.formatRenegotiationOf,
        formatDateOnlyBR(dateOnly(item.effectiveDate)),
        item.reason,
      ),
    })),
    ...records.data.renewals.map((item) => ({
      value: `renewal:${item.id}`,
      label: formatMessage(
        copyPt.formatRenewal,
        item.startsOn ? formatDateOnlyBR(dateOnly(item.startsOn)) : copyPt.noStartInformed,
      ),
    })),
  ];
  return (
    <SelectControl
      name="case-finance"
      label={required ? copyPt.linkedNegotiation : copyPt.linkedNegotiationOptional}
      error={error && copyPt.chooseTheNegotiationOfThisStudent}
      value={value || (required ? "" : "none")}
      choices={choices}
      onChange={(next) => onChange(next === "none" ? "" : next)}
    />
  );
}

function EmptyFinance({
  required,
  error,
}: {
  required: boolean;
  error: string | undefined;
}): ReactElement {
  return (
    <p role={required && error ? "alert" : "status"}>
      {required
        ? copyPt.registerAFinancialTransactionToLinkHerHere
        : copyPt.noNegotiationsRegisteredInTheFinancial}
    </p>
  );
}
