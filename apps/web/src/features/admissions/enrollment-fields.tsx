"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import {
  Field,
  FieldError,
  FormRow,
  FormSection,
  Label,
  SearchSelect,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { TextControl } from "~/features/classes/form-controls";
import { maskDateBR, maskPhoneBR } from "~/lib/masks";
import { enrollmentMinor, type EnrollmentFieldsProps } from "./enrollment-model";
export function EnrollmentMode({ draft, change }: EnrollmentFieldsProps): ReactElement {
  return (
    <SegmentedControl
      size="sm"
      aria-label={copyPt.studentRegistration}
      value={draft.mode}
      onValueChange={(value) => {
        if (value === "create" || value === "existing") change("mode", value);
      }}
    >
      <SegmentedControlItem value="create">{copyPt.newStudent}</SegmentedControlItem>
      <SegmentedControlItem value="existing">{copyPt.alreadyRegistered}</SegmentedControlItem>
    </SegmentedControl>
  );
}
export function ExistingEnrollmentStudent({
  draft,
  change,
  errors,
  locked,
}: EnrollmentFieldsProps & { locked: boolean }): ReactElement {
  const results = trpc.students.search.useQuery(
    { query: draft.search || draft.name || " " },
    { enabled: !locked },
  );
  return (
    <Field>
      <Label>{copyPt.student}</Label>
      <SearchSelect
        name="student"
        placeholder={copyPt.searchStudentByName}
        query={draft.search}
        value={draft.student}
        options={(results.data ?? []).map((row) => ({ id: row.id, label: row.fullName }))}
        loading={results.isFetching}
        failed={results.isError}
        onQueryChange={(value) => change("search", value)}
        onSelect={(value) => change("student", value)}
        onClear={() => change("student", null)}
        invalid={Boolean(errors.student)}
        disabled={locked}
        openOnFocus
      />
      <FieldError match={Boolean(errors.student)}>{errors.student}</FieldError>
    </Field>
  );
}
export function NewEnrollmentStudent(props: EnrollmentFieldsProps): ReactElement {
  const { draft, change, errors } = props;
  return (
    <>
      <FormSection title={copyPt.studentRegistration}>
        <TextControl
          name="name"
          label={copyPt.fullName}
          placeholder={copyPt.fullStudentName}
          value={draft.name}
          onChange={(value) => change("name", value)}
          error={errors.name}
        />
        <div className="w-44">
          <TextControl
            name="birthDate"
            label={copyPt.dateOfBirth3}
            placeholder={copyPt.ddMmYyyyLabel}
            inputMode="numeric"
            value={draft.birthDate}
            onChange={(value) => change("birthDate", maskDateBR(value))}
            error={errors.birthDate}
          />
        </div>
        <p className="text-caption text-muted-foreground">
          {copyPt.phoneAndEmailWillBeTakenFromTheLead}
        </p>
      </FormSection>
      {enrollmentMinor(draft, props.today) && <EnrollmentGuardian {...props} />}
    </>
  );
}
function EnrollmentGuardian({ draft, change, errors }: EnrollmentFieldsProps): ReactElement {
  return (
    <FormSection title={copyPt.responsibleForTheMinor}>
      <FormRow columns={2}>
        <TextControl
          name="guardianName"
          label={copyPt.guardiansName}
          placeholder={copyPt.fullName}
          value={draft.guardianName}
          onChange={(value) => change("guardianName", value)}
          error={errors.guardianName}
        />
        <TextControl
          name="guardianPhone"
          label={copyPt.telephoneOfTheGuardian}
          placeholder="(11) 99999-9999"
          inputMode="tel"
          value={draft.guardianPhone}
          onChange={(value) => change("guardianPhone", maskPhoneBR(value))}
          error={errors.guardianPhone}
        />
      </FormRow>
    </FormSection>
  );
}
