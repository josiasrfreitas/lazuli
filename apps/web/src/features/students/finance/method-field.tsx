"use client";
import { useState, type ReactElement } from "react";
import { Input } from "@lazuli/ui";
import {
  capitalizePaymentMethodName,
  financeCreatePaymentMethodInputSchema,
  MAX_PAYMENT_METHOD_NAME_LENGTH,
} from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { Field, Pick } from "./inputs";
import { useLedger } from "./store";
import styles from "./panel.module.css";

const NEW = "new";
/** The methods of the school; one it does not have yet is written in the same place. */
export function MethodField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}): ReactElement {
  const { methods } = useLedger();
  const [adding, setAdding] = useState(false);
  if (adding)
    return (
      <NewMethod
        onAdded={(code) => {
          setAdding(false);
          if (code) onChange(code);
        }}
      />
    );
  return (
    <Field label={copyPt.form}>
      {(id) => (
        <Pick
          id={id}
          onChange={(next) => {
            if (next === NEW) setAdding(true);
            else onChange(next === "" ? null : next);
          }}
          options={[
            { id: "", label: copyPt.ledgerMethodUnknown },
            ...methods.map(({ code, name }) => ({ id: code, label: name })),
            { id: NEW, label: copyPt.payOther },
          ]}
          value={value ?? ""}
        />
      )}
    </Field>
  );
}

/** Writing a name the school already has takes that one. */
type AddedMethod = { code: string; name: string; existed: boolean };
type NewMethod = {
  name: string;
  write: (name: string) => void;
  error: string | null;
  pending: boolean;
  add: () => void;
};
/** One more method of the school, which every form of this page then offers. */
export function useNewMethod(onAdded: (method: AddedMethod) => void): NewMethod {
  const { methods, studentId } = useLedger();
  const utils = trpc.useUtils();
  const create = trpc.finance.createPaymentMethod.useMutation();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = (): void => {
    if (create.isPending) return;
    const input = financeCreatePaymentMethodInputSchema.safeParse({ name });
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? copyPt.pleaseInformAFormOfPayment);
      return;
    }
    create.mutate(input.data, {
      onSuccess: ({ code, name: written, allowsExternalInstallments: credit }) => {
        utils.finance.studentLedger.setData({ studentId }, (now) =>
          now && !now.methods.some((row) => row.code === code)
            ? { ...now, methods: [...now.methods, { code, name: written, credit }] }
            : now,
        );
        void utils.finance.paymentMethods.invalidate();
        onAdded({ code, name: written, existed: methods.some((row) => row.code === code) });
      },
      onError: (cause) => setError(cause.message),
    });
  };
  const write = (next: string): void => {
    setName(capitalizePaymentMethodName(next));
    setError(null);
  };
  return { name, write, error, pending: create.isPending, add };
}

function NewMethod({ onAdded }: { onAdded: (code: string | null) => void }): ReactElement {
  const { name, write, error, pending, add } = useNewMethod(({ code }) => onAdded(code));
  return (
    <Field
      hint={
        <span className={styles.choices}>
          <button className={styles.link} disabled={pending} onClick={add} type="button">
            {copyPt.add}
          </button>
          <button className={styles.link} onClick={() => onAdded(null)} type="button">
            {copyPt.cancel}
          </button>
          {error ? <span role="alert">{error}</span> : null}
        </span>
      }
      label={copyPt.payOtherMethod}
    >
      {(id) => (
        <Input
          autoComplete="off"
          autoFocus
          id={id}
          invalid={error !== null}
          maxLength={MAX_PAYMENT_METHOD_NAME_LENGTH}
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onAdded(null);
            }
            if (event.key !== "Enter") return;
            // Adds the method, and does not register the receipt.
            event.preventDefault();
            add();
          }}
          placeholder={copyPt.exampleTransfer}
          size="sm"
          value={name}
        />
      )}
    </Field>
  );
}
