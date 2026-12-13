import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { MessageSquare } from "lucide-react";
import { Field, FieldError, FormRow, FormSection, Label, Textarea } from "@lazuli/ui";
import type { leadCaptureSchema, z } from "@lazuli/validators";
import { maskDateBR, maskPhoneBR } from "~/lib/masks";
import { LeadSourceFields } from "./lead-source-fields";
import { TextControl } from "~/features/classes/form-controls";
import { InterestChoice } from "./candidate-fields";
export type Draft = Omit<z.infer<typeof leadCaptureSchema>, "id" | "birthDate"> & {
  birthDate: string;
};
type Props = {
  draft: Draft;
  errors: Record<string, string>;
  change: <Key extends keyof Draft>(key: Key, value: Draft[Key]) => void;
};
export function LeadCaptureContactFields(props: Props): ReactElement {
  return (
    <FormSection title={copyPt.studentAndContact}>
      <LeadIdentityFields {...props} />
      <LeadContactChannels {...props} />
      <LeadProfileFields {...props} />
    </FormSection>
  );
}
function LeadIdentityFields({ draft, errors, change }: Props): ReactElement {
  return (
    <>
      {" "}
      <InterestChoice
        label={copyPt.whosGettingInTouch}
        value={draft.contactRole}
        options={{ STUDENT: copyPt.studentHimselfGreater, GUARDIAN: copyPt.responsibleMinor }}
        onChange={(value) => {
          change("contactRole", value as Draft["contactRole"]);
          change("contactOwner", value as Draft["contactOwner"]);
          if (value === "STUDENT") change("contactName", "");
        }}
      />
      <TextControl
        name="lead-name"
        label={copyPt.studentName}
        placeholder={copyPt.fullStudentName}
        value={draft.fullName}
        onChange={(value) => change("fullName", value)}
        error={errors.fullName}
      />
      {draft.contactRole === "GUARDIAN" && (
        <>
          <TextControl
            name="contactName"
            label={copyPt.guardiansName}
            placeholder={copyPt.fullNameOfTheGuardian}
            value={draft.contactName ?? ""}
            onChange={(value) => change("contactName", value)}
            error={errors.contactName}
          />
          <InterestChoice
            label={copyPt.whoseContactIsBelow}
            value={draft.contactOwner}
            options={{ GUARDIAN: copyPt.guardian, STUDENT: copyPt.student }}
            onChange={(value) => change("contactOwner", value as Draft["contactOwner"])}
          />
        </>
      )}
    </>
  );
}
function LeadContactChannels({ draft, errors, change }: Props): ReactElement {
  return (
    <FormRow columns={2}>
      <TextControl
        name="phone"
        label={copyPt.phone}
        placeholder="(11) 99999-9999"
        inputMode="tel"
        value={draft.phone ?? ""}
        onChange={(value) =>
          change(
            "phone",
            value.trimStart().startsWith("+") ? value.trimStart() : maskPhoneBR(value),
          )
        }
        error={errors.phone}
      />
      <TextControl
        name="email"
        label={copyPt.email}
        placeholder={copyPt.nameExampleCom}
        inputMode="email"
        value={draft.email ?? ""}
        onChange={(value) => change("email", value)}
        error={errors.email}
      />
    </FormRow>
  );
}
function LeadProfileFields({ draft, errors, change }: Props): ReactElement {
  return (
    <div className="grid items-start gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <div className="max-w-40">
        <TextControl
          name="birthDate"
          label={copyPt.birthOptional}
          placeholder={copyPt.ddMmYyyyLabel}
          inputMode="numeric"
          value={draft.birthDate}
          onChange={(value) => change("birthDate", maskDateBR(value))}
          error={errors.birthDate}
        />
      </div>
      <LeadSourceFields draft={draft} change={change} errors={errors} />
    </div>
  );
}
export function LeadCaptureNotesField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}): ReactElement {
  return (
    <Field name="notes">
      <Label htmlFor="lead-notes">
        <span className="inline-flex items-center gap-1.5">
          <MessageSquare className="size-3.5" aria-hidden="true" />
          {copyPt.remarksOptional}
        </span>
      </Label>
      <Textarea
        id="lead-notes"
        name="notes"
        autoComplete="off"
        rows={4}
        maxLength={2000}
        placeholder={copyPt.objectivesWithEnglishPreferencesOrFirstContactInformation}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        invalid={Boolean(error)}
        aria-describedby={error ? "lead-notes-error" : undefined}
      />
      {error && (
        <FieldError id="lead-notes-error" match>
          {error}
        </FieldError>
      )}
    </Field>
  );
}
