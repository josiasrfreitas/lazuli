import copyPt from "../i18n/pt";
import type { ReactElement } from "react";
import { Field, FieldError, Input, Label } from "@lazuli/ui";

export type DocumentInput = {
  name: string;
  value: string;
  error: string | undefined;
  change: (value: string) => void;
};

export function IdentityDocuments({
  cpf,
  rg,
}: {
  cpf: DocumentInput;
  rg: DocumentInput;
}): ReactElement {
  return (
    <>
      <DocumentInputField field={cpf} label={copyPt.cpf} />
      <DocumentInputField field={rg} label={copyPt.rg} />
    </>
  );
}

function DocumentInputField({
  field,
  label,
}: {
  field: DocumentInput;
  label: "CPF" | "RG";
}): ReactElement {
  return (
    <Field name={field.name}>
      <Label>{label}</Label>
      <Input
        name={field.name}
        autoComplete="off"
        size="sm"
        inputMode={label === "CPF" ? "numeric" : "text"}
        value={field.value}
        invalid={Boolean(field.error)}
        placeholder={label === "CPF" ? "000.000.000-00" : "00.000.000-X"}
        onChange={(event) => field.change(event.target.value)}
      />
      {field.error && <FieldError match>{field.error}</FieldError>}
    </Field>
  );
}
