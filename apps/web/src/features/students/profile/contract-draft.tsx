import copyPt from "../../../i18n/pt";
import { useState, useId, type ReactElement } from "react";
import {
  missingStudentContractFields,
  contractPreviewPerson,
  supplementContractPerson,
  contractSupplementValue,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import {
  Button,
  Checkbox,
  Field,
  FormRow,
  FormSection,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  FieldError,
} from "@lazuli/ui";
import { DraftPreview, type DocumentOptions } from "./contract-preview";
import { maskDateBR, maskPhoneBR } from "~/lib/masks";
import type { StudentProfile } from "./logic";
import type { FinanceContract } from "./contract-invoice";

type Terms = NonNullable<FinanceContract["draftTerms"]>;
type Person = NonNullable<StudentContractPreviewInput["contractingParty"]>;
type Supplements = Partial<Record<keyof Person, string>>;
const fields = {
  name: [copyPt.name, copyPt.fullName],
  birthDate: [copyPt.dateOfBirth, copyPt.ddMmYyyyLabel],
  cpf: ["CPF", "000.000.000-00"],
  rg: ["RG", copyPt.rgNumber],
  phone: [copyPt.phone, "(11) 99999-9999"],
  email: [copyPt.email, copyPt.nameExampleCom],
  address: [copyPt.address, copyPt.streetNumberAndNeighborhood],
  cityState: ["Cidade/UF", "Cidade/UF"],
} as const;
const messages: Supplements = {
  birthDate: copyPt.enterAValidDateBeforeToday,
  phone: copyPt.enterTheAreaCodeAndPhoneNumber,
  email: copyPt.enterAValidEmail,
  cpf: copyPt.enterAn11DigitCpf,
};
const MAX_FIELD_LENGTH = 512;
const keys = Object.keys(fields) as (keyof Person)[];
function missing(value: string | null): boolean {
  return !value?.trim() || value.trim().toLowerCase() === "a conferir";
}
function fieldMode(key: keyof Person): "tel" | "numeric" | undefined {
  if (key === "phone") return "tel";
  return key === "cpf" || key === "birthDate" ? "numeric" : undefined;
}
function fieldValue(key: keyof Person, raw: string): string {
  if (key === "birthDate") return maskDateBR(raw);
  return key === "phone" ? maskPhoneBR(raw) : raw;
}

function MissingFields({
  source,
  values,
  onChange,
  today,
  onlyRg = false,
  student = false,
}: {
  source: Person;
  values: Supplements;
  onChange: (next: Supplements) => void;
  student?: boolean;
  today: string;
  onlyRg?: boolean;
}): ReactElement | null {
  const [touched, setTouched] = useState<Set<keyof Person>>(new Set());
  const absent = keys.filter(
    (key) => (!onlyRg || key === "rg") && (!student || key !== "rg") && missing(source[key]),
  );
  if (absent.length === 0) return null;
  return (
    <FormSection title={student ? copyPt.student : copyPt.contractingParty}>
      <FormRow columns={2}>
        {absent.map((key) => {
          const value = values[key] ?? "";
          const invalid =
            touched.has(key) &&
            value.length > 0 &&
            !contractSupplementValue(key, { value: value.trim(), today });
          return (
            <Field key={key}>
              <Label>{fields[key][0]}</Label>
              <Input
                size="sm"
                autoComplete="off"
                name={(student ? "student-" : "party-") + key}
                aria-required
                maxLength={MAX_FIELD_LENGTH}
                placeholder={fields[key][1]}
                inputMode={fieldMode(key)}
                value={value}
                invalid={invalid}
                onBlur={() => setTouched((previous) => new Set(previous).add(key))}
                onChange={(event) => {
                  const raw = event.target.value;
                  onChange({
                    ...values,
                    [key]: fieldValue(key, raw),
                  });
                }}
              />
              {invalid && (
                <FieldError match>{messages[key] ?? "Revise o preenchimento."}</FieldError>
              )}
            </Field>
          );
        })}
      </FormRow>
    </FormSection>
  );
}

type Signer = "student" | "guardian" | "other";
type DraftProps = { contractId: string; profile: StudentProfile; terms: Terms; today: string };
function useDraft({ profile, terms, today }: DraftProps): {
  input: StudentContractPreviewInput;
  fields: DraftFieldsProps;
} {
  const [signer, setSigner] = useState<Signer | "">("");
  const [studentValues, setStudent] = useState<Supplements>({});
  const [partyValues, setParty] = useState<Supplements>({});
  const [waived, setWaived] = useState(false);
  const studentSource = contractPreviewPerson(profile.contact, profile.address);
  const student = supplementContractPerson(studentSource, { values: studentValues, today });
  const guardian = signer === "guardian" ? profile.guardian : null;
  const partySource =
    signer === "student" ? student : contractPreviewPerson(guardian, guardian?.address ?? null);
  const input: StudentContractPreviewInput = {
    ...terms,
    enrollmentFeeCents: terms.enrollmentFeeCents ?? (waived ? 0 : null),
    student,
    contractingParty: signer
      ? supplementContractPerson(partySource, { values: partyValues, today })
      : null,
    issuedOn: today,
    materialOffers: [],
    contractualObservations: "",
    imageClause: "omitted",
  };
  return {
    input,
    fields: {
      signer,
      setSigner,
      studentSource,
      studentValues,
      setStudent,
      partySource,
      partyValues,
      setParty,
      waived,
      setWaived,
      hasGuardian: Boolean(profile.guardian),
      guardianName: guardian?.fullName,
      needsFee: terms.enrollmentFeeCents === null,
    },
  };
}
export function ContractDraft(props: DraftProps): ReactElement {
  const formId = useId();
  const [preview, setPreview] = useState<StudentContractPreviewInput | null>(null);
  const [options, setOptions] = useState<DocumentOptions>({
    observations: "",
    includeImageClause: false,
  });
  const { input, fields: draftFields } = useDraft(props);
  const pending = missingStudentContractFields(input);
  const ready = pending.length === 0;
  const { signer, studentValues, partyValues, waived } = draftFields;
  return (
    <div className="mt-4 grid gap-3 text-sm">
      <details>
        <summary className="cursor-pointer font-semibold text-heading">
          {copyPt.prepareContract}
        </summary>
        <form
          className="mt-3 grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) setPreview(input);
          }}
          id={formId}
        >
          <DraftFields {...draftFields} today={props.today} />
        </form>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <DraftStatus pending={pending} samePerson={signer === "student"} />
        <Button type="submit" form={formId} size="sm" disabled={!ready}>
          {copyPt.viewPreview}
        </Button>
      </div>
      {ready && preview && signer && (
        <DraftPreview
          input={preview}
          request={{
            contractId: props.contractId,
            studentId: props.profile.id,
            signer,
            studentValues,
            partyValues,
            waived,
            ...options,
          }}
          setOptions={setOptions}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

type DraftFieldsProps = {
  signer: Signer | "";
  setSigner: (signer: Signer) => void;
  studentSource: Person;
  studentValues: Supplements;
  setStudent: (next: Supplements) => void;
  partySource: Person;
  partyValues: Supplements;
  setParty: (next: Supplements) => void;
  waived: boolean;
  setWaived: (next: boolean) => void;
  hasGuardian: boolean;
  guardianName: string | undefined;
  needsFee: boolean;
};
function DraftFields(props: DraftFieldsProps & { today: string }): ReactElement {
  const {
    signer,
    setSigner,
    studentSource,
    studentValues,
    setStudent,
    partySource,
    partyValues,
    setParty,
    waived,
    setWaived,
    hasGuardian,
    guardianName,
    needsFee,
  } = props;
  return (
    <>
      <FormSection
        title={copyPt.whoSignsTheContract}
        description={copyPt.additionalDetailsAppearInThePdfAndDoNot}
      >
        <SegmentedControl
          size="sm"
          wrap
          aria-label={copyPt.contractingParty}
          value={signer}
          onValueChange={(value) => {
            if (value === "student" || value === "guardian" || value === "other") {
              setSigner(value);
              setParty({});
            }
          }}
        >
          <SegmentedControlItem value="student">{copyPt.student}</SegmentedControlItem>
          {hasGuardian && (
            <SegmentedControlItem value="guardian">{copyPt.guardian}</SegmentedControlItem>
          )}
          <SegmentedControlItem value="other">{copyPt.someoneElse}</SegmentedControlItem>
        </SegmentedControl>
        {guardianName && <p>{guardianName}</p>}
      </FormSection>
      <MissingFields
        today={props.today}
        source={studentSource}
        values={studentValues}
        onChange={setStudent}
        student
      />
      {signer && (
        <MissingFields
          today={props.today}
          key={signer}
          source={partySource}
          values={partyValues}
          onChange={setParty}
          onlyRg={signer === "student"}
        />
      )}
      {needsFee && (
        <label className="flex items-center gap-2">
          <Checkbox checked={waived} onCheckedChange={setWaived} />
          {copyPt.iConfirmTheReEnrollmentFeeWaiver}
        </label>
      )}
    </>
  );
}

function DraftStatus({
  pending: all,
  samePerson,
}: {
  pending: string[];
  samePerson: boolean;
}): ReactElement {
  const pending = samePerson
    ? all.filter((item) => !item.endsWith("do contratante") || item === "RG do contratante")
    : all;
  const editable = pending.filter((item) => /aluno|contratante|matrícula/iu.test(item));
  const other = pending.filter((item) => !editable.includes(item));
  return (
    <div role="status" className="min-w-0 flex-1 text-muted-foreground">
      {pending.length === 0 && <p>{copyPt.allDetailsAreReadyForPreview}</p>}
      {other.length > 0 && (
        <p>
          {copyPt.reviewInEnrollmentOrFinance} {other.join(" · ")}
        </p>
      )}
      {editable.length > 0 && (
        <p>
          {copyPt.requiredBeforePreview} {editable.join(" · ")}
        </p>
      )}
    </div>
  );
}
