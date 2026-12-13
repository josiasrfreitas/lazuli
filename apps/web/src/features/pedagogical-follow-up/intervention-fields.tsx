"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { FormRow, FormSection } from "@lazuli/ui";
import { CalendarDays, FileText, MessageSquare, UserRound } from "lucide-react";
import { SelectControl, TextControl } from "~/features/classes/form-controls";
import { maskDateBR } from "~/lib/masks";
import { NarrativeField } from "~/features/shared/task-form";

import { FormFieldLoading } from "./form-field-loading";
export { MotivatingOccurrenceFields } from "./intervention-occurrences";

type Fields = { title: string; responsibleId: string; performedOn: string; treatment: string };
type FieldProps = {
  values: Fields;
  change: (name: keyof Fields, value: string) => void;
  errors: Record<string, string>;
  staff: { id: string; name: string }[];
  staffLoading?: boolean;
  responsibleHint?: string | undefined;
};
export function InterventionFields({
  values,
  change,
  errors,
  staff,
  staffLoading = false,
  responsibleHint,
}: FieldProps): ReactElement {
  return (
    <FormSection title={copyPt.treatmentPerformed}>
      <TextControl
        name="intervention-title"
        label={copyPt.description}
        labelIcon={<FileText aria-hidden="true" className="size-3.5 text-muted-foreground" />}
        value={values.title}
        onChange={(value) => change("title", value)}
        placeholder={copyPt.eGTalkAboutParticipationInLessons}
        error={errors.title}
      />
      <NarrativeField
        name="treatment"
        label={copyPt.whatsDone}
        labelIcon={<MessageSquare aria-hidden="true" className="size-3.5 text-muted-foreground" />}
        value={values.treatment}
        onChange={(value) => change("treatment", value)}
        placeholder={copyPt.describeTheConversationOrientationOrActionPerformed}
        error={errors.treatment}
        rows={6}
      />
      <InterventionResponsibilityFields
        values={values}
        change={change}
        errors={errors}
        staff={staff}
        staffLoading={staffLoading}
        responsibleHint={responsibleHint}
      />
    </FormSection>
  );
}

function InterventionResponsibilityFields({
  values,
  change,
  errors,
  staff,
  staffLoading,
  responsibleHint,
}: FieldProps): ReactElement {
  return (
    <FormRow columns={2}>
      <div className="grid min-w-0 gap-1.5">
        {staffLoading ? (
          <FormFieldLoading label={copyPt.guardian} />
        ) : (
          <SelectControl
            name="responsibleId"
            label={copyPt.guardian}
            labelIcon={<UserRound aria-hidden="true" className="size-3.5 text-muted-foreground" />}
            value={values.responsibleId}
            onChange={(value) => change("responsibleId", value)}
            choices={staff.map((row) => ({ value: row.id, label: row.name }))}
            error={errors.responsibleId}
          />
        )}
        {responsibleHint && <p className="text-caption text-muted-foreground">{responsibleHint}</p>}
      </div>
      <TextControl
        name="performedOn"
        label={copyPt.treatmentDate}
        labelIcon={<CalendarDays aria-hidden="true" className="size-3.5 text-muted-foreground" />}
        value={values.performedOn}
        onChange={(value) => change("performedOn", maskDateBR(value))}
        placeholder={copyPt.ddMmYyyyLabel}
        inputMode="numeric"
        error={errors.performedOn}
      />
    </FormRow>
  );
}
