"use client";
import type { ReactElement } from "react";
import { Input, toastManager } from "@lazuli/ui";
import { MAX_PAYMENT_METHOD_NAME_LENGTH } from "@lazuli/validators";
import { TaskDialog } from "~/features/shared/task-form";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field } from "./inputs";
import { useNewMethod } from "./method-field";

const FORM_ID = "new-payment-method";
const NAME = "payment-method-name";

/** The same as writing one while receiving, without any receipt to register. */
export function MethodDialog({ onClose }: { onClose: () => void }): ReactElement {
  const { name, write, error, pending, add } = useNewMethod((method) => {
    toastManager.add({
      title: formatMessage(copyPt.ledgerMethodCreated, method.name),
      type: "success",
    });
    onClose();
  });
  return (
    <TaskDialog
      description={copyPt.ledgerNewMethodNote}
      firstField={NAME}
      formId={FORM_ID}
      onClose={onClose}
      pending={pending}
      pendingLabel={copyPt.creating}
      size="compact"
      submitLabel={copyPt.ledgerCreateMethod}
      title={copyPt.ledgerNewMethod}
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Field hint={error ? <span role="alert">{error}</span> : undefined} label={copyPt.name}>
          {(id) => (
            <Input
              autoComplete="off"
              disabled={pending}
              id={id}
              invalid={error !== null}
              maxLength={MAX_PAYMENT_METHOD_NAME_LENGTH}
              name={NAME}
              onChange={(event) => write(event.target.value)}
              placeholder={copyPt.exampleTransfer}
              value={name}
            />
          )}
        </Field>
      </form>
    </TaskDialog>
  );
}
