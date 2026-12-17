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
import { ToastAlert, Button, Field, Input, Label, Textarea } from "@lazuli/ui";
import { studentUpdateContactInputSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { maskCpfBR, maskRgBR, maskDateBR, maskPhoneBR, parseDateBR } from "~/lib/masks";
import { formatDateOnlyBR } from "~/lib/format";
import { registrationDocuments } from "../registration-documents";
import type { StudentProfile } from "./logic";
import styles from "./student-registration.module.css";

type ContactEditTarget = "student" | "guardian" | "address" | "guardianAddress" | "notes";
export type RegistrationEditTarget = ContactEditTarget | "status";
export const REGISTRATION_EDIT_TITLES: Record<RegistrationEditTarget, string> = {
  status: "Situação acadêmica",
  student: copyPt.studentData,
  guardian: copyPt.responsibleForTheStudent2,
  address: copyPt.studentAddress,
  guardianAddress: copyPt.guardiansAddress,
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
  cpf: ["CPF", "000.000.000-00"],
  rg: ["RG", "00.000.000-X"],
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
  if (target === "address") return initialAddressValues(profile.address);
  if (target === "guardianAddress") return initialAddressValues(profile.guardian?.address);
  return initialPersonValues(profile, target);
}

function initialAddressValues(
  address: StudentProfile["address"] | undefined,
): Record<string, string> {
  return Object.fromEntries(ADDRESS_FIELDS.map((key) => [key, address?.[key] ?? ""]));
}

function initialPersonValues(
  profile: StudentProfile,
  target: "student" | "guardian",
): Record<string, string> {
  const person = target === "guardian" ? profile.guardian : profile.contact;
  const common = initialContactValues(person);
  if (target === "guardian")
    return { ...common, relationship: profile.guardian?.relationship ?? "" };
  return common;
}

function initialContactValues(
  person: StudentProfile["guardian"] | StudentProfile["contact"],
): Record<string, string> {
  return {
    fullName: person?.fullName ?? "",
    phone: person?.phone ?? "",
    email: person?.email ?? "",
    ...registrationDocuments(person),
    birthDate: person?.birthDate ? formatDateOnlyBR(person.birthDate) : "",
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
  | { address: Record<string, string | null> }
  | { guardian: { mode: "update"; input: { address: Record<string, string | null> } } } {
  if (target === "guardianAddress")
    return { guardian: { mode: "update", input: { address: person } } };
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

  return errors;
}

function missingPair(first: string | undefined, second: string | undefined): boolean {
  return !first?.trim() && !second?.trim();
}

function requiredEditorErrors(values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!("fullName" in values)) return errors;
  if (missingPair(values.cpf, values.rg)) errors.cpf = "Informe o CPF ou RG.";
  if (!("relationship" in values) && !values.birthDate?.trim())
    errors.birthDate = "Informe o nascimento.";
  if (missingPair(values.phone, values.email)) errors.phone = "Informe telefone ou e-mail.";
  return errors;
}

function omitUnchangedDocuments(
  person: Record<string, string | null>,
  source: StudentProfile["contact"] | StudentProfile["guardian"],
): void {
  const previous = registrationDocuments(source);
  if ((person.cpf ?? "") === previous.cpf) delete person.cpf;
  if ((person.rg ?? "") === previous.rg) delete person.rg;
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
  if (target === "student") omitUnchangedDocuments(person, profile.contact);
  if (target === "guardian" && profile.guardian) omitUnchangedDocuments(person, profile.guardian);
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
  const [expected] = useState(() => ({
    version: args.profile.notesVersion,
    noteId: args.profile.profileNoteId,
  }));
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
          ...expected,
          notes: args.values.notes?.trim() ? args.values.notes : null,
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
    setErrors((current) => ({
      ...current,
      [key]: "",
      ...(key === "rg" && !values.cpf?.trim() ? { cpf: "" } : {}),
    }));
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
  if (target === "address" || target === "guardianAddress") return [...ADDRESS_FIELDS];
  if (target === "notes") return [];
  return [
    "fullName",
    ...(target === "guardian" ? ["relationship"] : []),
    "birthDate",
    "cpf",
    "rg",
    "phone",
    "email",
  ];
}

function EditorFields(props: EditorFieldsProps): ReactElement {
  return (
    <fieldset disabled={props.saving} className={styles.editFields}>
      <legend className="sr-only">{REGISTRATION_EDIT_TITLES[props.target]}</legend>
      {editorFieldNames(props.target).map((key) => (
        <EditorTextField key={key} name={key} {...props} />
      ))}
      {props.target === "notes" && <EditorNotesField {...props} />}
    </fieldset>
  );
}

function editorInputMode(name: string): "tel" | "numeric" | "email" | "text" {
  if (name === "phone") return "tel";
  if (name === "cpf" || name === "birthDate" || name === "postalCode") return "numeric";
  if (name === "email") return "email";
  return "text";
}

function normalizeEditorValue(name: string, value: string): string {
  if (name === "rg") return maskRgBR(value);
  if (name === "cpf") return maskCpfBR(value);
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
      data-wide={
        name === "fullName" ||
        (name === "email" && !("relationship" in values)) ||
        name === "street"
      }
    >
      <Label htmlFor={`registration-${name}`}>{FIELDS[name]![0]}</Label>
      <Input
        aria-required={
          name === "fullName" || (name === "birthDate" && !("relationship" in values)) || undefined
        }
        id={`registration-${name}`}
        name={name}
        autoComplete="off"
        size="sm"
        placeholder={FIELDS[name]![1]}
        value={normalizeEditorValue(name, values[name] ?? "")}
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
