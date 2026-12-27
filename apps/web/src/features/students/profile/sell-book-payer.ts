import { useState } from "react";
import type { FormProps } from "~/features/contracts/contract-form-fields";
import {
  emptyContractFields,
  payerDocumentInput,
  type ContractFields,
} from "~/features/contracts/contract-form-model";
import { payerErrors } from "~/features/contracts/new-contract-state";
import copyPt from "../../../i18n/pt";

export type KnownPayer = { id: string; name: string };

type Issues = Parameters<typeof payerErrors>[0];

export type SalePayer = {
  form: Pick<FormProps, "fields" | "errors" | "change">;
  /** What the sale sends; the schema says what is missing. */
  input: object;
  refuse: (issues: Issues) => void;
};

function salePayerInput(fields: ContractFields): object {
  if (fields.payerMode === "existing") return { mode: "existing", payerId: fields.payerId };
  return {
    mode: "create",
    name: fields.payerName,
    ...payerDocumentInput(fields),
    phone: fields.payerPhone.trim() || undefined,
    email: fields.payerEmail.trim() || undefined,
  };
}

/** Without a contract nobody says who pays, so the sale asks, as the contract form does. */
export function useSalePayer({
  studentId,
  payer,
}: {
  studentId: string;
  payer: KnownPayer | null;
}): SalePayer {
  const [fields, setFields] = useState<ContractFields>({
    ...emptyContractFields,
    studentId,
    payerId: payer?.id ?? "",
    payerLabel: payer?.name ?? "",
    payerName: payer?.name ?? "",
  });
  const [errors, setErrors] = useState<FormProps["errors"]>({});
  return {
    form: {
      fields,
      errors,
      change: (name, value) => {
        setFields((now) => ({ ...now, [name]: value }));
        setErrors({});
      },
    },
    input: salePayerInput(fields),
    refuse: (issues) => {
      const found = payerErrors(issues);
      const missing = fields.payerMode === "existing" && Object.keys(found).length > 0;
      setErrors(missing ? { payerId: copyPt.chooseThePayer } : found);
    },
  };
}
