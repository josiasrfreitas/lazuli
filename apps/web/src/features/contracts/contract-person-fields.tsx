"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { FormRow } from "@lazuli/ui";
import { PersonDocumentField } from "~/components/person-document-field";
import { maskPhoneBR } from "~/lib/masks";
import type { FormProps } from "./contract-form-fields";
import { TextField } from "./contract-text-field";

type PersonProps = Pick<FormProps, "fields" | "errors" | "change"> & { kind: "student" | "payer" };
const PERSON_FIELDS = {
  student: {
    documentType: "studentDocumentType",
    documentNumber: "studentDocumentNumber",
    phone: "studentPhone",
    email: "studentEmail",
  },
  payer: {
    documentType: "payerDocumentType",
    documentNumber: "payerDocumentNumber",
    phone: "payerPhone",
    email: "payerEmail",
  },
} as const;

export function PersonDocument({ kind, fields, errors, change }: PersonProps): ReactElement {
  const names = PERSON_FIELDS[kind];
  return (
    <PersonDocumentField
      required
      name={names.documentNumber}
      value={fields[names.documentNumber]}
      error={errors[names.documentNumber] ?? errors[names.documentType]}
      onChange={(document) => {
        change(names.documentNumber, document.documentNumber);
        change(names.documentType, document.documentType ?? "");
      }}
    />
  );
}

export function InlinePersonFields(props: PersonProps): ReactElement {
  const { kind, fields, errors, change } = props;
  const names = PERSON_FIELDS[kind];
  return (
    <div className="space-y-3">
      <FormRow columns={2}>
        <TextField
          name={names.phone}
          label={kind === "payer" ? copyPt.phone : copyPt.telephoneOptional}
          placeholder="(00) 00000-0000"
          value={fields[names.phone]}
          error={errors[names.phone]}
          onChange={(value) => change(names.phone, maskPhoneBR(value))}
        />
        <TextField
          name={names.email}
          label={kind === "payer" ? copyPt.email : copyPt.emailOptional}
          placeholder={copyPt.nameExampleCom}
          value={fields[names.email]}
          error={errors[names.email]}
          onChange={(value) => change(names.email, value)}
        />
      </FormRow>
      {kind === "payer" && (
        <p className="text-caption text-muted-foreground">
          {copyPt.pleaseInformAtLeastOneContactTelephoneOrEmail}
        </p>
      )}
      {kind === "student" && (
        <p className="text-caption text-muted-foreground">
          {copyPt.theStudentWillBeRegisteredWhenHeCreatesContract}
        </p>
      )}
    </div>
  );
}
