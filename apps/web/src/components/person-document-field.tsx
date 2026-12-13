import copyPt from "../i18n/pt";
import type { ReactElement } from "react";
import { Field, FieldError, Input, Label } from "@lazuli/ui";
import { detectPersonDocument } from "@lazuli/validators";

type Props = {
  name: string;
  requiredCpf?: boolean;
  required?: boolean;
  value: string;
  error?: string | undefined;
  onChange: (document: { documentType: "CPF" | "RG" | undefined; documentNumber: string }) => void;
};

export function PersonDocumentField({
  name,
  value,
  error,
  onChange,
  requiredCpf = false,
  required = false,
}: Props): ReactElement {
  return (
    <Field name={name}>
      <Label>{documentLabel(requiredCpf, required)}</Label>
      <Input
        aria-required={required || requiredCpf || undefined}
        autoComplete="off"
        inputMode={requiredCpf ? "numeric" : undefined}
        invalid={Boolean(error)}
        name={name}
        onChange={(event) => onChange(detectPersonDocument(event.target.value))}
        placeholder={requiredCpf ? "000.000.000-00" : copyPt.enterCpfOrRg}
        size={requiredCpf ? "compact-responsive" : "sm"}
        value={value}
      />
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

function documentLabel(cpfOnly: boolean, required: boolean): string {
  if (cpfOnly) return "CPF";
  return required ? copyPt.cpfOrRg : copyPt.cpfOrRgOptional;
}
