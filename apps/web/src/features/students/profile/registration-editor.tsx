"use client";
import copyPt from "../../../i18n/pt";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  ToastAlert,
  Button,
  Field,
  Input,
  Label,
  Textarea,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { studentUpdateContactInputSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { maskDateBR, maskPhoneBR, parseDateBR } from "~/lib/masks";
import { formatDateOnlyBR } from "~/lib/format";
import type { StudentProfile } from "./logic";
import styles from "./student-registration.module.css";

type ContactEditTarget = "student" | "guardian" | "address" | "notes";
export type RegistrationEditTarget = ContactEditTarget | "status";
export const REGISTRATION_EDIT_TITLES: Record<RegistrationEditTarget, string> = {
  status: "Situação acadêmica",
  student: copyPt.studentData,
  guardian: copyPt.responsibleForTheStudent2,
  address: copyPt.studentAddress,
  notes: copyPt.gradesOnTheStudent,
};
type EditorProps = {
  profile: StudentProfile;
  target: ContactEditTarget;
  onCancel: () => void;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
};
type EditorModel = {
  form: RefObject<HTMLFormElement | null>;
  values: Record<string, string>;
  errors: Record<string, string>;
  failure: string;
  saving: boolean;
  change: (key: string, value: string) => void;
  save: () => Promise<void>;
};
const ADDRESS_FIELDS = [
  "street",
  "number",
  "complement",
  "neighborhood",
  "city",
  "state",
  "postalCode",
] as const;
const FIELDS: Record<string, [string, string]> = {
  fullName: [copyPt.fullName, copyPt.fullName],
  birthDate: [copyPt.dateOfBirth, copyPt.ddMmYyyyLabel],
  documentNumber: [copyPt.documentNumber, copyPt.cpfOrRgNumber],
  phone: [copyPt.phone, "(82) 99999-9999"],
  email: [copyPt.email, copyPt.nameExampleCom],
  relationship: [copyPt.relationship, copyPt.eGMotherFatherGrandmother],
  street: [copyPt.street, copyPt.streetName],
  number: [copyPt.number, "123"],
  complement: [copyPt.addressLine2, copyPt.apartmentBuilding],
  neighborhood: [copyPt.neighborhood, copyPt.neighborhoodName],
  city: [copyPt.city, copyPt.cityName],
  state: ["UF", "AL"],
  postalCode: ["CEP", "00000-000"],
};
function initialValues(profile: StudentProfile, target: ContactEditTarget): Record<string, string> {
  if (target === "notes") return { notes: profile.notes ?? "" };
  if (target === "address") return initialAddressValues(profile);
  return initialPersonValues(profile, target);
}

function initialAddressValues(profile: StudentProfile): Record<string, string> {
  return Object.fromEntries(ADDRESS_FIELDS.map((key) => [key, profile.address?.[key] ?? ""]));
}

function initialPersonValues(
  profile: StudentProfile,
  target: "student" | "guardian",
): Record<string, string> {
  const person = target === "guardian" ? profile.guardian : profile.contact;
  const common = { ...initialContactValues(person), documentNumber: person?.documentNumber ?? "" };
  if (target === "guardian")
    return { ...common, relationship: profile.guardian?.relationship ?? "" };
  return {
    ...common,
    birthDate: profile.contact.birthDate ? formatDateOnlyBR(profile.contact.birthDate) : "",
  };
}

function initialContactValues(
  person: StudentProfile["guardian"] | StudentProfile["contact"],
): Record<string, string> {
  return {
    fullName: person?.fullName ?? "",
    phone: person?.phone ?? "",
    email: person?.email ?? "",
    documentType: person?.documentType ?? "",
  };
}

function emptyToNull(value: string): string | null {
  return value.trim() || null;
}

function contactInput({
  profile,
  target,
  person,
}: {
  profile: StudentProfile;
  target: ContactEditTarget;
  person: Record<string, string | null>;
}):
  | Record<string, string | null>
  | { guardian: { mode: "update" | "create"; input: Record<string, string | null> } }
  | { address: Record<string, string | null> } {
  if (target === "guardian")
    return { guardian: { mode: profile.guardian ? "update" : "create", input: person } };
  if (target === "address") return { address: person };
  return person;
}

type EditorValidation = {
  errors: Record<string, string>;
  parsed: ReturnType<typeof studentUpdateContactInputSchema.safeParse> | null;
};

function validateFieldValues(
  values: Record<string, string>,
  person: Record<string, string | null>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if ("fullName" in values && !values.fullName?.trim())
    errors.fullName = "Informe o nome completo.";
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(values.email))
    errors.email = "Informe um e-mail válido.";
  if (values.birthDate) {
    const birthDate = parseDateBR(values.birthDate);
    if (birthDate) person.birthDate = birthDate;
    else errors.birthDate = "Informe uma data válida.";
  }
  Object.assign(errors, requiredEditorErrors(values));
  if (values.documentNumber && !values.documentType) errors.documentType = "Escolha CPF ou RG.";
  return errors;
}

function requiredEditorErrors(values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [field, message] of [
    ["documentNumber", copyPt.enterACpfOrRgNumber],
    ["birthDate", copyPt.enterTheBirth],
  ] as const) {
    if (field in values && !values[field]?.trim()) errors[field] = message;
  }
  if ("phone" in values && !values.phone?.trim() && !values.email?.trim())
    errors.phone = "Informe telefone ou e-mail.";
  return errors;
}

function validateEditorValues({
  profile,
  target,
  values,
}: {
  profile: StudentProfile;
  target: ContactEditTarget;
  values: Record<string, string>;
}): EditorValidation {
  const person = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, emptyToNull(value)]),
  );
  const errors = validateFieldValues(values, person);
  const parsed =
    target === "notes"
      ? null
      : studentUpdateContactInputSchema.safeParse(contactInput({ profile, target, person }));
  if (parsed && !parsed.success)
    for (const issue of parsed.error.issues) errors[String(issue.path.at(-1))] ??= issue.message;
  return { errors, parsed };
}
type SaveArgs = EditorProps & {
  values: Record<string, string>;
  saving: boolean;
  form: RefObject<HTMLFormElement | null>;
  setErrors: Dispatch<SetStateAction<Record<string, string>>>;
  setFailure: Dispatch<SetStateAction<string>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
};

function useEditorSave(args: SaveArgs): () => Promise<void> {
  const contact = trpc.students.updateContact.useMutation();
  const notes = trpc.students.updateNotes.useMutation();
  const utils = trpc.useUtils();
  return async () => {
    if (args.saving) return;
    const validation = validateEditorValues({
      profile: args.profile,
      target: args.target,
      values: args.values,
    });
    if (Object.keys(validation.errors).length > 0) {
      args.setErrors(validation.errors);
      requestAnimationFrame(() => {
        const invalid = args.form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        (invalid?.querySelector<HTMLElement>("button:not(:disabled)") ?? invalid)?.focus();
      });
      return;
    }
    args.setSaving(true);
    args.onBusyChange(true);
    args.setFailure("");
    try {
      if (args.target === "notes")
        await notes.mutateAsync({
          id: args.profile.id,
          notes: emptyToNull(args.values.notes ?? ""),
        });
      else if (validation.parsed?.success)
        await contact.mutateAsync({ id: args.profile.id, input: validation.parsed.data });
      await Promise.all([
        utils.students.byId.invalidate({ id: args.profile.id }),
        utils.students.list.invalidate(),
      ]);
      args.onDirtyChange(false);
      args.onSaved();
    } catch (error) {
      args.setFailure(error instanceof Error ? error.message : copyPt.unableToSaveTryAgain);
    } finally {
      args.setSaving(false);
      args.onBusyChange(false);
    }
  };
}

function useEditorModel(props: EditorProps): EditorModel {
  const [initial] = useState(() => initialValues(props.profile, props.target));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current
      ?.querySelector<HTMLInputElement | HTMLTextAreaElement>(copyPt.inputTexttarea)
      ?.focus();
  }, []);
  function change(key: string, value: string): void {
    const next = { ...values, [key]: value };
    setValues(next);
    setErrors((current) => ({ ...current, [key]: "" }));
    setFailure("");
    props.onDirtyChange(Object.keys(next).some((field) => next[field] !== initial[field]));
  }
  const save = useEditorSave({ ...props, values, saving, form, setErrors, setFailure, setSaving });
  return { form, values, errors, failure, saving, change, save };
}

export function RegistrationEditor(props: EditorProps): ReactElement {
  const { target, onCancel } = props;
  const { form, values, errors, failure, saving, change, save } = useEditorModel(props);
  return (
    <form
      ref={form}
      className={styles.editor}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <EditorFields
        target={target}
        saving={saving}
        values={values}
        errors={errors}
        onChange={change}
      />
      {failure && <ToastAlert variant="destructive">{failure}</ToastAlert>}
      <div className={styles.editActions}>
        <Button variant="ghost" type="button" disabled={saving} onClick={onCancel}>
          {copyPt.cancel}
        </Button>
        <Button type="submit" loading={saving}>
          {copyPt.saveChanges}
        </Button>
      </div>
    </form>
  );
}

type EditorFieldsProps = {
  target: ContactEditTarget;
  saving: boolean;
  values: Record<string, string>;
  errors: Record<string, string>;
  onChange: (key: string, value: string) => void;
};

function editorFieldNames(target: ContactEditTarget): string[] {
  if (target === "address") return [...ADDRESS_FIELDS];
  if (target === "notes") return [];
  return [
    "fullName",
    target === "student" ? "birthDate" : "relationship",
    "phone",
    "documentType",
    "documentNumber",
    "email",
  ];
}

function EditorFields(props: EditorFieldsProps): ReactElement {
  return (
    <fieldset disabled={props.saving} className={styles.editFields}>
      <legend className="sr-only">{REGISTRATION_EDIT_TITLES[props.target]}</legend>
      {editorFieldNames(props.target).map((key) =>
        key === "documentType" ? (
          <DocumentTypeField key={key} {...props} />
        ) : (
          <EditorTextField key={key} name={key} {...props} />
        ),
      )}
      {props.target === "notes" && <EditorNotesField {...props} />}
    </fieldset>
  );
}

function DocumentTypeField({ values, errors, onChange }: EditorFieldsProps): ReactElement {
  return (
    <Field className="registration-edit-field">
      <Label id="registration-document-type">{copyPt.document}</Label>
      <SegmentedControl
        size="sm"
        aria-labelledby="registration-document-type"
        aria-describedby={errors.documentType ? "registration-error-documentType" : undefined}
        value={values.documentType || null}
        invalid={Boolean(errors.documentType)}
        onValueChange={(value) => onChange("documentType", value ?? "")}
      >
        <SegmentedControlItem value="CPF">{copyPt.cpf}</SegmentedControlItem>
        <SegmentedControlItem value="RG">{copyPt.rg}</SegmentedControlItem>
      </SegmentedControl>
      {errors.documentType && (
        <p id="registration-error-documentType" className={styles.fieldError}>
          {errors.documentType}
        </p>
      )}
    </Field>
  );
}

function editorInputMode(name: string): "tel" | "numeric" | "email" | "text" {
  if (name === "phone") return "tel";
  if (name === "birthDate" || name === "postalCode") return "numeric";
  if (name === "email") return "email";
  return "text";
}

function normalizeEditorValue(name: string, value: string): string {
  if (name === "phone") return maskPhoneBR(value);
  if (name === "birthDate") return maskDateBR(value);
  return value;
}

function EditorTextField({
  name,
  values,
  errors,
  onChange,
}: EditorFieldsProps & { name: string }): ReactElement {
  return (
    <Field
      className="registration-edit-field"
      data-wide={name === "fullName" || name === "email" || name === "street"}
    >
      <Label htmlFor={`registration-${name}`}>{FIELDS[name]![0]}</Label>
      <Input
        aria-required={["fullName", "birthDate", "documentNumber"].includes(name) || undefined}
        id={`registration-${name}`}
        name={name}
        autoComplete="off"
        size="sm"
        placeholder={FIELDS[name]![1]}
        value={values[name] ?? ""}
        invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `registration-error-${name}` : undefined}
        inputMode={editorInputMode(name)}
        onChange={(event) => onChange(name, normalizeEditorValue(name, event.target.value))}
      />
      {errors[name] && (
        <p id={`registration-error-${name}`} className={styles.fieldError}>
          {errors[name]}
        </p>
      )}
    </Field>
  );
}

function EditorNotesField({ values, onChange }: EditorFieldsProps): ReactElement {
  return (
    <Field className="registration-edit-field" data-wide="true">
      <Label htmlFor="registration-notes">{copyPt.notes}</Label>
      <Textarea
        id="registration-notes"
        name="notes"
        autoComplete="off"
        placeholder={copyPt.preferencesCombinedStudentOrGuardianInformationNextContact}
        rows={7}
        value={values.notes ?? ""}
        onChange={(event) => onChange("notes", event.target.value)}
      />
    </Field>
  );
}
