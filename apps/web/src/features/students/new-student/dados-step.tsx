import copyPt from "../../../i18n/pt";
import { createContext, useContext, type JSX as ReactJSX } from "react";
import type { ComponentProps, FormEvent, ReactElement, ReactNode } from "react";

import { SelectionValue, Badge, Field, FieldError, FormSection, Input, Label } from "@lazuli/ui";
import { type DocumentInput, IdentityDocuments } from "~/components/identity-documents";

import type { EnrollmentDocuments } from "~/features/student-documents/use-enrollment-documents";
import styles from "./enrollment-documents.module.css";

import type { NewStudentErrors, NewStudentFieldName, NewStudentFields } from "./reducer";

const SelectedFieldsContext = createContext<Partial<NewStudentFields>>({});

export const DADOS_FORM_ID = "new-student-dados";

export type FieldChangeHandler = (field: NewStudentFieldName, value: string) => void;

export type FieldsProps = {
  fields: NewStudentFields;
  errors: NewStudentErrors;
  onFieldChange: FieldChangeHandler;
};

type InputAttributes = Pick<ComponentProps<"input">, "type" | "inputMode" | "maxLength">;

function TextField({
  label,
  name,
  placeholder,
  required = false,
  value,
  error,
  onChange,
  ...input
}: InputAttributes & {
  label: string;
  name: NewStudentFieldName;
  placeholder: string;
  required?: boolean;
  value: string;
  error: string | undefined;
  onChange: FieldChangeHandler;
}): ReactElement {
  const selected = useContext(SelectedFieldsContext);
  return (
    <Field>
      <Label>{label}</Label>
      {selected[name] && value ? (
        <SelectionValue value={value} />
      ) : (
        <Input
          {...input}
          aria-required={required || undefined}
          autoComplete="off"
          invalid={error !== undefined}
          name={name}
          onChange={(event) => onChange(name, event.target.value)}
          placeholder={placeholder}
          size="sm"
          value={value}
        />
      )}
      {error === undefined ? null : <FieldError match>{error}</FieldError>}
    </Field>
  );
}

function DocumentFields({
  errors,
  fields,
  onFieldChange,
  guardian = false,
}: FieldsProps & { guardian?: boolean }): ReactElement {
  const field = (name: NewStudentFieldName): DocumentInput => ({
    name,
    value: fields[name],
    error: errors[name],
    change: (value: string) => onFieldChange(name, value),
  });
  return (
    <IdentityDocuments
      cpf={field(guardian ? "guardianCpf" : "cpf")}
      rg={field(guardian ? "guardianRg" : "rg")}
    />
  );
}

type GuardianSectionProps = FieldsProps & {
  minor: boolean;
  compact?: boolean;
  action?: ReactNode;
};

const MINOR_DESCRIPTION = copyPt.requiredMinorsNameNumberOrIdPhoneOrEmail;

function GuardianFields({
  errors,
  fields,
  minor,
  onFieldChange,
}: FieldsProps & { minor: boolean }): ReactElement {
  return (
    <div className="grid gap-3">
      <div className={styles.guardianNameAndDate}>
        <TextField
          error={errors.guardianName}
          label={copyPt.guardiansName}
          name="guardianName"
          onChange={onFieldChange}
          placeholder={copyPt.fullName}
          required={minor}
          value={fields.guardianName}
        />
        <TextField
          label={copyPt.dateOfBirth}
          name="guardianBirthDate"
          inputMode="numeric"
          placeholder={copyPt.ddMmYyyyLabel}
          value={fields.guardianBirthDate}
          error={errors.guardianBirthDate}
          onChange={onFieldChange}
        />
      </div>
      <div className={styles.contactDocuments}>
        <DocumentFields guardian fields={fields} errors={errors} onFieldChange={onFieldChange} />

        <TextField
          error={errors.guardianPhone}
          inputMode="tel"
          label={copyPt.phone}
          name="guardianPhone"
          onChange={onFieldChange}
          placeholder="(11) 99999-9999"
          type="tel"
          value={fields.guardianPhone}
        />
        <TextField
          error={errors.guardianEmail}
          label={copyPt.emailLabel}
          name="guardianEmail"
          onChange={onFieldChange}
          placeholder={copyPt.nameExampleCom}
          type="email"
          value={fields.guardianEmail}
        />
      </div>
    </div>
  );
}

function GuardianSection(props: GuardianSectionProps): ReactElement {
  const { minor } = props;
  const description = props.compact || !minor ? undefined : MINOR_DESCRIPTION;

  return (
    <FormSection
      description={description}
      action={props.action}
      className="data-[compact=true]:col-span-full"
      data-compact={props.compact}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          {copyPt.guardian}
          <Badge variant={minor ? "info" : "neutral"}>
            {minor ? copyPt.mandatory : copyPt.optional}
          </Badge>
        </span>
      }
    >
      <GuardianFields {...props} />
    </FormSection>
  );
}

export type DadosStepProps = FieldsProps & {
  minor: boolean;
  /** Enter in any field and the footer's "Avançar" both land here. */
  onSubmit: () => void;
};

/** Name and birth date first: the date decides whether a guardian is required. */
function IdentitySection(
  props: FieldsProps & { nameField?: ReactNode; action?: ReactNode },
): ReactElement {
  const { errors, fields, onFieldChange } = props;

  return (
    <FormSection title={copyPt.identification} action={props.action}>
      <div className={styles.nameAndDate}>
        {props.nameField ?? (
          <TextField
            error={errors.fullName}
            label={copyPt.fullName}
            name="fullName"
            onChange={onFieldChange}
            placeholder={copyPt.asShownOnTheDocument}
            required
            value={fields.fullName}
          />
        )}
        <TextField
          label={copyPt.dateOfBirth}
          name="birthDate"
          inputMode="numeric"
          placeholder={copyPt.ddMmYyyyLabel}
          required
          value={fields.birthDate}
          error={errors.birthDate}
          onChange={onFieldChange}
        />
      </div>
      <ContactSection {...props} />
    </FormSection>
  );
}

function ContactSection({ errors, fields, onFieldChange }: FieldsProps): ReactElement {
  return (
    <div
      className={styles.contactDocuments}
      role="group"
      aria-label={copyPt.documentsAndContactInformation}
    >
      <DocumentFields fields={fields} errors={errors} onFieldChange={onFieldChange} />
      <TextField
        error={errors.phone}
        inputMode="tel"
        label={copyPt.phone}
        name="phone"
        onChange={onFieldChange}
        placeholder="(11) 99999-9999"
        type="tel"
        value={fields.phone}
      />
      <TextField
        error={errors.email}
        label={copyPt.emailLabel}
        name="email"
        onChange={onFieldChange}
        placeholder={copyPt.nameExampleCom}
        type="email"
        value={fields.email}
      />
    </div>
  );
}

/**
 * Step 1 of the wizard: identity, contact, guardian. A real `form` so Enter
 * advances; the footer submits it by `id` from outside the scrolling body.
 */
export function DadosStep(props: DadosStepProps): ReactElement {
  const { minor, onSubmit, ...fieldsProps } = props;

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form className="grid gap-5" id={DADOS_FORM_ID} noValidate onSubmit={handleSubmit}>
      <IdentitySection {...fieldsProps} />

      <GuardianSection {...fieldsProps} minor={minor} />
    </form>
  );
}

export function IntakeStudentFields(
  props: Omit<DadosStepProps, "onSubmit"> & {
    nameField: ReactNode;
    selectedFields?: Partial<NewStudentFields>;
    documents: EnrollmentDocuments;
    studentId?: string | undefined;
  },
): ReactJSX.Element {
  return (
    <SelectedFieldsContext.Provider value={props.selectedFields ?? {}}>
      <div className="grid gap-3 sm:gap-5">
        <IdentitySection {...props} />

        <GuardianSection {...props} compact />
      </div>
    </SelectedFieldsContext.Provider>
  );
}
