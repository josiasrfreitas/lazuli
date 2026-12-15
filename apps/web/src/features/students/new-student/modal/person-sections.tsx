"use client";

import { Badge, Button, Field, Label, SearchSelect, SelectionValue, ToastAlert } from "@lazuli/ui";
import { Link2 } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import { maskCpfBR, maskPhoneBR, maskRgBR } from "~/lib/masks";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import { leadStudentFields } from "../new-student-prefill";
import type { NewStudentFieldName, NewStudentFields } from "../reducer";
import { DateField, ErrorText, Row, Section, TextField } from "./fields";
import styles from "./form.module.css";
import { ageInYears } from "./summary-model";

const MIN_LEAD_QUERY = 2;

type ContactNames = {
  birth?: string;
  cpf: string;
  rg: string;
  phone: string;
  email: string;
};

/** Birth, CPF, RG, phone and e-mail in one line, the same for whoever the person is. */
export function ContactRow({
  names,
  values,
  errors,
  locked = {},
  onChange,
}: {
  names: ContactNames;
  values: Record<string, string | undefined>;
  errors: Record<string, string | undefined>;
  /** Values that came from the linked lead and are read, not typed. */
  locked?: Record<string, string | undefined>;
  onChange: (name: string, value: string) => void;
}): ReactElement {
  const { birth } = names;
  const field = (
    name: string,
  ): {
    name: string;
    value: string;
    error: string | undefined;
    locked: boolean;
    onChange: (value: string) => void;
  } => ({
    name,
    value: values[name] ?? "",
    error: errors[name],
    locked: Boolean(locked[name]),
    onChange: (value) => onChange(name, value),
  });
  return (
    <div className={`${styles.row} ${styles.people}`} data-without-birth={birth ? undefined : true}>
      {birth ? <DateField {...field(birth)} label={copyPt.dateOfBirth} span="s2" /> : null}
      <TextField
        {...field(names.cpf)}
        inputMode="numeric"
        label={copyPt.cpf}
        mask={maskCpfBR}
        placeholder="000.000.000-00"
        span={birth ? "s2" : "s3"}
      />
      <TextField
        {...field(names.rg)}
        label={copyPt.rg}
        mask={maskRgBR}
        placeholder="00.000.000-X"
        span="s2"
      />
      <TextField
        {...field(names.phone)}
        inputMode="tel"
        label={copyPt.phone}
        mask={maskPhoneBR}
        placeholder="(11) 99999-9999"
        span={birth ? "s2" : "s3"}
      />
      <TextField
        {...field(names.email)}
        inputMode="email"
        label={copyPt.email}
        placeholder={copyPt.nameExampleCom}
      />
    </div>
  );
}

const STUDENT_NAMES = {
  birth: "birthDate",
  cpf: "cpf",
  rg: "rg",
  phone: "phone",
  email: "email",
} as const;
const GUARDIAN_NAMES = {
  birth: "guardianBirthDate",
  cpf: "guardianCpf",
  rg: "guardianRg",
  phone: "guardianPhone",
  email: "guardianEmail",
} as const;

function changeField(
  model: EnrollmentModel,
  { field, value }: { field: NewStudentFieldName; value: string },
): void {
  model.setDirty(true);
  model.dispatch({ type: "fieldChanged", field, value });
  model.setError("");
}

/** What the linked lead already answered. Resuming a student leaves every field open. */
function lockedFields(model: EnrollmentModel): Partial<NewStudentFields> {
  return model.lead && !model.existingStudentId ? leadStudentFields(model.lead) : {};
}

function leadOptions(model: EnrollmentModel): { id: string; label: string; description: string }[] {
  if (model.candidateId || model.draftLead || model.search.length < MIN_LEAD_QUERY) return [];
  return (model.leads.data?.rows ?? []).map((row) => ({
    id: row.id,
    label: row.fullName,
    description: [row.contactName, row.phone, row.email].filter(Boolean).join(" · "),
  }));
}

function leadLookup(model: EnrollmentModel): { loading: boolean; failed: boolean } {
  if (model.candidateId)
    return { loading: model.candidate.isFetching, failed: model.candidate.isError };
  const enabled = !model.draftLead && model.search.length >= MIN_LEAD_QUERY;
  return { loading: enabled && model.leads.isFetching, failed: enabled && model.leads.isError };
}

function chooseLead(model: EnrollmentModel, id: string): void {
  model.setDirty(true);
  model.setDraftLead(null);
  model.setCandidateId(id);
  model.setSelectedId("");
  model.setError("");
}

/** The name looks for a lead while it is typed; a linked lead shows as a choice. */
function NameField({ model }: { model: EnrollmentModel }): ReactElement {
  const { state, lead, existingStudentId, draftLead, search } = model;
  const error = state.errors.fullName;
  const name = state.fields.fullName;
  if (existingStudentId || (draftLead && !lead))
    return (
      <TextField
        error={error}
        label={copyPt.studentName}
        name="fullName"
        onChange={(value) => changeField(model, { field: "fullName", value })}
        placeholder={copyPt.fullName}
        span="s12"
        value={name}
      />
    );
  const lookup = leadLookup(model);
  return (
    <div className={styles.s12}>
      <Field name="fullName">
        <Label>{copyPt.studentName}</Label>
        {lead ? (
          <SelectionValue
            clearLabel={copyPt.unlinkTheLeadAndClearTheData}
            onClear={model.clearLead}
            value={name}
          />
        ) : (
          <SearchSelect
            emptyMessage={search.length < MIN_LEAD_QUERY ? copyPt.enterTheStudentsName : ""}
            failed={lookup.failed}
            invalid={Boolean(error)}
            loading={lookup.loading}
            minQueryLength={1}
            name="fullName"
            onClear={model.clearLead}
            onQueryChange={(value) => changeField(model, { field: "fullName", value })}
            onSelect={(row) => chooseLead(model, row.id)}
            options={leadOptions(model)}
            placeholder={copyPt.enterToSearchForLeadsOrRegisterAStudent}
            query={name}
            resultsOnly
            showSearchIcon
            size="md"
            value={null}
          />
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </Field>
    </div>
  );
}

function LinkedLead({ model }: { model: EnrollmentModel }): ReactElement | null {
  if (!model.lead || model.existingStudentId) return null;
  return (
    <p className={`${styles.facts} ${motion.enter}`}>
      <span className="inline-flex items-center gap-1.5">
        <Link2 aria-hidden="true" className="size-4" />
        {copyPt.linkedLead}
      </span>
      <Button onClick={model.clearLead} size="inline" type="button" variant="link">
        {copyPt.unlink}
      </Button>
    </p>
  );
}

function LeadProblems({ model }: { model: EnrollmentModel }): ReactElement | null {
  const { lead, existingStudentId, candidate, candidateId } = model;
  return (
    <>
      {lead?.studentId && !existingStudentId ? (
        <ToastAlert variant="warning">
          {copyPt.thisLeadIsAlreadyConnectedToAStudent}{" "}
          <Link className="underline" href={`/alunos/${lead.studentId}`}>
            {copyPt.openRegister}
          </Link>
        </ToastAlert>
      ) : null}
      {candidate.isError && candidateId ? (
        <ToastAlert variant="destructive">
          {candidate.error.message}
          <Button onClick={() => void candidate.refetch()} variant="ghost">
            {copyPt.tryAgain2}
          </Button>
        </ToastAlert>
      ) : null}
    </>
  );
}

export function StudentSection({ model }: { model: EnrollmentModel }): ReactElement {
  const { fields, errors } = model.state;
  return (
    <Section action={<LinkedLead model={model} />} title={copyPt.student}>
      <Row>
        <NameField model={model} />
      </Row>
      <ContactRow
        errors={errors}
        locked={lockedFields(model) as Record<NewStudentFieldName, string>}
        names={STUDENT_NAMES}
        onChange={(name, value) =>
          changeField(model, { field: name as NewStudentFieldName, value })
        }
        values={fields as Record<NewStudentFieldName, string>}
      />
      <LeadProblems model={model} />
    </Section>
  );
}

function guardianRule(minor: boolean, age: number | null): string {
  if (!minor) return copyPt.optional;
  return age === null
    ? copyPt.mandatory
    : formatMessage(copyPt.formatRequiredTheStudentIsYearsOld, age);
}

export function GuardianSection({ model }: { model: EnrollmentModel }): ReactElement {
  const { minor, today } = model;
  const { fields, errors } = model.state;
  const rule = guardianRule(minor, ageInYears(fields.birthDate, today));
  const locked = lockedFields(model);
  return (
    <Section
      note={
        <span className={motion.value} key={rule}>
          <Badge variant={minor ? "info" : "neutral"}>{rule}</Badge>
        </span>
      }
      title={copyPt.guardian}
    >
      <Row>
        <TextField
          error={errors.guardianName}
          label={copyPt.guardiansName}
          locked={Boolean(locked.guardianName)}
          name="guardianName"
          onChange={(value) => changeField(model, { field: "guardianName", value })}
          placeholder={copyPt.fullName}
          required={minor}
          span="s12"
          value={fields.guardianName}
        />
      </Row>
      <ContactRow
        errors={errors}
        locked={locked as Record<NewStudentFieldName, string>}
        names={GUARDIAN_NAMES}
        onChange={(name, value) =>
          changeField(model, { field: name as NewStudentFieldName, value })
        }
        values={fields as Record<NewStudentFieldName, string>}
      />
    </Section>
  );
}
