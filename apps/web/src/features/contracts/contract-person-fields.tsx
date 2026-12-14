"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { FormRow } from "@lazuli/ui";
import { IdentityDocuments } from "~/components/identity-documents";
import { maskPhoneBR } from "~/lib/masks";
import type { FormProps } from "./contract-form-fields";
import { TextField } from "./contract-text-field";

type PersonProps = Pick<FormProps, "fields" | "errors" | "change"> & { kind: "student" | "payer" };
const PERSON_FIELDS = {
  student: {
    phone: "studentPhone",
    email: "studentEmail",
  },
  payer: {
    cpf: "payerCpf",
    rg: "payerRg",
    phone: "payerPhone",
    email: "payerEmail",
  },
} as const;

export function PayerDocument({ fields, errors, change }: Omit<PersonProps, "kind">): ReactElement {
  const { cpf, rg } = PERSON_FIELDS.payer;
  return (
    <IdentityDocuments
      cpf={{
        name: cpf,
        value: fields[cpf],
        error: errors[cpf],
        change: (value) => change(cpf, value),
      }}
      rg={{ name: rg, value: fields[rg], error: errors[rg], change: (value) => change(rg, value) }}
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
      {/* The validation error repeats this hint, so it stands in for it. */}
      {kind === "payer" && !errors.payerPhone && !errors.payerEmail && (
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
