import copyPt from "../../../i18n/pt";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type RefObject,
  type Dispatch,
  type SetStateAction,
  type ReactElement,
} from "react";
import { flushSync } from "react-dom";
import {
  missingStudentContractFields,
  contractPreviewPerson,
  supplementContractPerson,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import {
  Button,
  Checkbox,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@lazuli/ui";
import { DiscardRegistrationDialog } from "~/features/shared/discard-registration-dialog";
import { useScrollToError } from "~/lib/scroll-to-error";
import { DraftPreview, type DocumentOptions } from "./contract-preview";
import type { StudentProfile } from "./logic";
import type { FinanceContract } from "./contract-invoice";
import { SignerChoice, DraftPersonFields } from "./contract-draft-fields";
import {
  keys,
  missingKeys,
  otherParty,
  requiredKey,
  validatedValue,
  type Signer,
  type Values,
} from "./contract-draft-logic";
import { blankValues, useDraftSave, type DraftValues, type SaveState } from "./contract-draft-save";

type Terms = NonNullable<FinanceContract["draftTerms"]>;
type DraftProps = {
  contractId: string;
  profile: StudentProfile;
  terms: Terms;
  today: string;
  onBack: () => void;
  exit: Ref<() => void>;
};
function documentInput(
  profile: StudentProfile,
  data: { signer: Signer; other: Values; terms: Terms; today: string; waived: boolean },
): StudentContractPreviewInput {
  const { terms, today, waived, signer, other } = data;
  const student = contractPreviewPerson(profile.contact, profile.address);
  const guardian = signer === "guardian" ? profile.guardian : null;
  const party =
    signer === "student" ? student : contractPreviewPerson(guardian, guardian?.address ?? null);
  return {
    ...terms,
    student,
    contractingParty:
      signer === "other"
        ? supplementContractPerson(party, { values: otherParty(other), today })
        : party,
    enrollmentFeeCents: terms.enrollmentFeeCents ?? (waived ? 0 : null),
    issuedOn: today,
    materialOffers: [],
    contractualObservations: "",
    imageClause: "omitted",
  };
}

type Setter<Value> = Dispatch<SetStateAction<Value>>;
type DraftModel = {
  initial: StudentProfile;
  today: string;
  terms: Terms;
  people: Signer[];
  signer: Signer | null;
  setSigner: Setter<Signer | null>;
  values: DraftValues;
  setValues: Setter<DraftValues>;
  waived: boolean;
  setWaived: Setter<boolean>;
  issues: string[];
  setIssues: Setter<string[]>;
  revision: number;
  setRevision: Setter<number>;
  checking: boolean;
  persistence: SaveState;
  preview: StudentContractPreviewInput | null;
  setPreview: Setter<StudentContractPreviewInput | null>;
  discard: boolean;
  setDiscard: Setter<boolean>;
  options: DocumentOptions;
  setOptions: Setter<DocumentOptions>;
  back: () => void;
  closePreview: () => void;
  previewTrigger: RefObject<HTMLButtonElement | null>;
  submit: () => Promise<void>;
};
function hasPendingChanges({
  values,
  saved,
  observations,
}: {
  values: DraftValues;
  saved: DraftValues;
  observations: string;
}): boolean {
  return (
    keys.some((key) =>
      Boolean(
        values.other[key]?.trim() ||
        (values.student[key]?.trim() && !saved.student[key]) ||
        (values.guardian[key]?.trim() && !saved.guardian[key]),
      ),
    ) || Boolean(observations.trim())
  );
}
function hasInvalidFields({
  people,
  values,
  initial,
  today,
}: Pick<DraftModel, "people" | "values" | "initial" | "today">): boolean {
  for (const who of people) {
    const data = values[who];
    const absent = missingKeys(initial, who);
    if (
      absent.some(
        (key) =>
          (data[key]?.trim() || requiredKey(key, { absent, values: data })) &&
          !validatedValue(key, { raw: data[key] ?? "", today }),
      )
    ) {
      return true;
    }
  }

  return false;
}
async function commitProfiles(
  commit: SaveState["commit"],
  { values, signer }: { values: DraftValues; signer: Signer },
): Promise<StudentProfile | null> {
  const result = await commit("student", values.student);
  if (result && signer === "guardian") return commit(signer, values.guardian);
  return result;
}
function useDraftPreview(): Pick<
  DraftModel,
  "preview" | "setPreview" | "previewTrigger" | "closePreview"
> {
  const [preview, setPreview] = useState<StudentContractPreviewInput | null>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  /** Closes only the preview and hands focus back to the button that opened it. */
  function closePreview(): void {
    // Show the draft and move focus in the same task: if the focused preview node vanished
    // first, the dialog would park focus on its own surface.
    flushSync(() => setPreview(null));
    previewTrigger.current?.focus();
  }
  return { preview, setPreview, previewTrigger, closePreview };
}

function useDraftModel({ profile, today, terms, onBack, exit }: DraftProps): DraftModel {
  const [initial] = useState(profile);
  const [values, setValues] = useState(blankValues);
  const [signer, setSigner] = useState<Signer | null>(null);
  const [waived, setWaived] = useState(false);
  const { preview, setPreview, previewTrigger, closePreview } = useDraftPreview();
  const [options, setOptions] = useState<DocumentOptions>({
    observations: "",
    includeImageClause: false,
  });
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const persistence = useDraftSave(initial, today);
  const { saved, saving, commit } = persistence;
  const people: Signer[] = signer && signer !== "student" ? ["student", signer] : ["student"];
  function back(): void {
    // Esc reaches the draft through the dialog: while previewing it only leaves the preview.
    if (preview) {
      closePreview();
      return;
    }
    if (checking || saving) return;
    if (hasPendingChanges({ values, saved, observations: options.observations })) setDiscard(true);
    else onBack();
  }
  useImperativeHandle(exit, () => back);
  async function submit(): Promise<void> {
    if (!signer || checking) return;
    if (hasInvalidFields({ people, values, initial, today })) {
      setRevision((count) => count + 1);
      return;
    }
    setChecking(true);
    try {
      const result = await commitProfiles(commit, { values, signer });
      if (!result) return;
      const input = documentInput(result, { signer, other: values.other, terms, today, waived });
      const missing = missingStudentContractFields(input);
      setIssues(missing);
      if (missing.length === 0) setPreview(input);
    } finally {
      setChecking(false);
    }
  }

  return {
    initial,
    today,
    terms,
    people,
    signer,
    setSigner,
    values,
    setValues,
    waived,
    setWaived,
    issues,
    setIssues,
    revision,
    setRevision,
    checking,
    persistence,
    preview,
    setPreview,
    discard,
    setDiscard,
    options,
    setOptions,
    back,
    closePreview,
    previewTrigger,
    submit,
  };
}
function DraftPeople({ model }: { model: DraftModel }): ReactElement {
  const {
    initial,
    today,
    people,
    values,
    setValues,
    revision,
    persistence: { saved, pending, saveField },
  } = model;
  return (
    <div
      className={
        people.length > 1 ? "grid min-w-0 items-start gap-4 lg:grid-cols-2" : "grid min-w-0 gap-4"
      }
    >
      {people.map((who) => (
        <div className="min-w-0 rounded-lg bg-muted p-3" key={who}>
          <DraftPersonFields
            who={who}
            title={personTitle(who, initial)}
            absent={missingKeys(initial, who)}
            values={values[who]}
            saved={saved[who]}
            pending={pending[who]}
            today={today}
            submitted={revision > 0}
            onChange={(key, value) =>
              setValues((previous) => ({
                ...previous,
                [who]: { ...previous[who], [key]: value },
              }))
            }
            onCommit={(key, value) => {
              if (who !== "other") void saveField(who, { key, value });
            }}
          />
        </div>
      ))}
    </div>
  );
}
type FormProps = { model: DraftModel; formId: string };
function DraftBody({ model, formId }: FormProps): ReactElement {
  const {
    initial,
    terms,
    revision,
    setRevision,
    signer,
    setSigner,
    checking,
    waived,
    setWaived,
    issues,
    setIssues,
    submit,
  } = model;
  const root = useScrollToError(revision);
  const focus = useRef<HTMLFormElement>(null);
  useEffect(() => {
    focus.current?.querySelector("button")?.focus();
  }, []);

  return (
    <DialogBody className="mt-4" ref={root}>
      <form
        id={formId}
        ref={focus}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset className="grid min-w-0 gap-3" disabled={checking}>
          <SignerChoice
            hasGuardian={Boolean(initial.guardian)}
            signer={signer}
            onSelect={(next) => {
              setSigner(next);
              setRevision(0);
              setIssues([]);
            }}
          />
          {signer && (
            <>
              <DraftPeople model={model} />
              {terms.enrollmentFeeCents === null && (
                <label className="flex items-center gap-2 text-control">
                  <Checkbox
                    checked={waived}
                    onCheckedChange={(value) => {
                      setWaived(value);
                      setIssues([]);
                    }}
                  />{" "}
                  {copyPt.iConfirmTheReEnrollmentFeeWaiver}
                </label>
              )}
            </>
          )}
        </fieldset>
      </form>
      {issues.length > 0 && (
        <p role="alert" className="mt-3 text-caption text-destructive">
          {copyPt.reviewToContinue} {issues.join(" · ")}
        </p>
      )}
    </DialogBody>
  );
}
function DraftFooter({ model, formId }: FormProps): ReactElement {
  const {
    signer,
    checking,
    back,
    persistence: { saved, error, saving },
  } = model;
  return (
    <DialogFooter className="mt-4">
      <div className="flex-1 self-center text-caption text-muted-foreground">
        {error ? (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        ) : (
          <p role="status">
            {saveStatus({
              signer,
              saving,
              hasSaved: Object.keys(saved.student).length + Object.keys(saved.guardian).length > 0,
            })}
          </p>
        )}
      </div>
      <Button variant="secondary" disabled={checking || saving} onClick={back}>
        {copyPt.back2}
      </Button>
      <Button
        ref={model.previewTrigger}
        type="submit"
        form={formId}
        disabled={!signer}
        loading={checking}
      >
        {copyPt.viewPreview}
      </Button>
    </DialogFooter>
  );
}
export function ContractDraft(props: DraftProps): ReactElement {
  const { contractId, onBack } = props;
  const formId = useId();
  const model = useDraftModel(props);
  const {
    initial,
    terms,
    preview,
    signer,
    values,
    waived,
    options,
    setOptions,
    discard,
    setDiscard,
  } = model;
  const previewing = Boolean(preview && signer);
  return (
    <>
      {/* Kept mounted while previewing, so Back returns to the same draft. */}
      <div className={previewing ? "hidden" : "contents"}>
        <DialogHeader className="sm:flex-row sm:items-baseline sm:gap-3">
          <DialogTitle>{copyPt.prepareContract}</DialogTitle>
          <DialogDescription>
            {[initial.contact.fullName, terms.classLabel].filter(Boolean).join(" · ")}
          </DialogDescription>
        </DialogHeader>

        <DraftBody model={model} formId={formId} />
        <DraftFooter model={model} formId={formId} />
      </div>
      {preview && signer && (
        <DraftPreview
          input={preview}
          request={{
            contractId,
            studentId: initial.id,
            signer,
            studentValues: {},
            partyValues: signer === "other" ? otherParty(values.other) : {},
            waived,
            ...options,
          }}
          setOptions={setOptions}
          onClose={model.closePreview}
        />
      )}
      {discard && (
        <DiscardRegistrationDialog
          onKeep={() => setDiscard(false)}
          onDiscard={onBack}
          copy={{
            title: copyPt.exitContractSetup,
            description: copyPt.pendingFieldsAndDetailsSpecificToThisContractWill,
            consequence: copyPt.detailsAlreadySavedInTheRecordWillBeKept,
            discard: copyPt.discardAndExit,
            keep: copyPt.keepFilling,
          }}
        />
      )}
    </>
  );
}
function personTitle(who: Signer, profile: StudentProfile): string {
  if (who === "student") return "Aluno · " + profile.contact.fullName;
  if (who === "guardian") return copyPt.guardianLabel + " " + (profile.guardian?.fullName ?? "");
  return copyPt.someoneElseThisContractOnly;
}
function saveStatus({
  signer,
  saving,
  hasSaved,
}: {
  signer: Signer | null;
  saving: boolean;
  hasSaved: boolean;
}): string {
  if (!signer) return copyPt.selectAnOptionToContinue;
  if (saving) return copyPt.savingToTheRecord;
  if (hasSaved) return copyPt.detailsSavedToTheProfile;
  return copyPt.studentAndGuardianDetailsAreSavedWhenYouLeave;
}
