import { maskCpfBR, maskRgBR } from "~/lib/masks";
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
      <DocumentInputField field={cpf} kind="cpf" />
      <DocumentInputField field={rg} kind="rg" />
    </>
  );
}

function DocumentInputField({
  field,
  kind,
}: {
  field: DocumentInput;
  kind: "cpf" | "rg";
}): ReactElement {
  return (
    <Field name={field.name}>
      <Label>{copyPt[kind]}</Label>
      <Input
        name={field.name}
        autoComplete="off"
        size="sm"
        inputMode={kind === "cpf" ? "numeric" : "text"}
        value={kind === "cpf" ? maskCpfBR(field.value) : maskRgBR(field.value)}
        invalid={Boolean(field.error)}
        placeholder={kind === "cpf" ? "000.000.000-00" : "00.000.000-X"}
        onChange={(event) =>
          field.change(
            kind === "cpf" ? maskCpfBR(event.target.value) : maskRgBR(event.target.value),
          )
        }
      />
      {field.error && <FieldError match>{field.error}</FieldError>}
    </Field>
  );
}
