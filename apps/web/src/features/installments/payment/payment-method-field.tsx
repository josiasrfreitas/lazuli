"use client";
import copyPt from "../../../i18n/pt";
import { Plus } from "lucide-react";
import {
  useId,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactElement,
  type SetStateAction,
} from "react";
import {
  capitalizePaymentMethodName,
  financeCreatePaymentMethodInputSchema,
  MAX_PAYMENT_METHOD_NAME_LENGTH,
} from "@lazuli/validators";
import {
  Button,
  cn,
  Field,
  FieldError,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import type { PaymentFormState } from "./logic";
import { isLocked } from "./payment-lines";
import styles from "./payment.module.css";

type PaymentMethodModel = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  error: string;
  setError: Dispatch<SetStateAction<string>>;
  create: ReturnType<typeof trpc.finance.createPaymentMethod.useMutation>;
  selected: PaymentFormState["methods"][number] | undefined;
  close: () => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};

function usePaymentMethodField(state: PaymentFormState): PaymentMethodModel {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const utils = trpc.useUtils();
  const create = trpc.finance.createPaymentMethod.useMutation();
  const selected = state.methods.find((method) => method.code === state.draft.method);

  const close = (): void => {
    setOpen(false);
    setName("");
    setError("");
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const parsed = financeCreatePaymentMethodInputSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? copyPt.pleaseInformAFormOfPayment);
      return;
    }
    create.mutate(parsed.data, {
      onSuccess: (method) => {
        utils.finance.paymentMethods.setData(undefined, (current) =>
          current?.some((item) => item.code === method.code)
            ? current
            : [...(current ?? []), method],
        );
        void utils.finance.paymentMethods.invalidate();
        chooseMethod(state, method);
        close();
      },
      onError: (cause) => setError(cause.message),
    });
  };

  return {
    open,
    setOpen,
    name,
    setName,
    error,
    setError,
    create,
    selected,
    close,
    submit,
  };
}

/** Every active method is one tap away; "Outra" creates the one the school does not have yet. */
export function PaymentMethodField({ state }: { state: PaymentFormState }): ReactElement {
  const label = useId();
  const model = usePaymentMethodField(state);
  const { selected } = model;
  return (
    <div className={styles.methodField}>
      <span id={label} className={styles.label}>
        {copyPt.form}
      </span>
      {state.methodsLoading && (
        <p role="status" className={styles.methodsLoading}>
          <span className="sr-only">{copyPt.loadingProgress}</span>
        </p>
      )}
      {state.methodsError && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.couldNotLoadPaymentForms}{" "}
          <Button type="button" variant="link" size="inline" onClick={state.refresh}>
            {copyPt.tryAgain2}
          </Button>
        </p>
      )}
      {!state.methodsLoading && !state.methodsError && (
        <div className={cn(styles.methodRow, styles.enter)}>
          <SegmentedControl
            size="sm"
            wrap
            aria-labelledby={label}
            disabled={isLocked(state)}
            invalid={state.revision > 0 && !selected}
            value={selected?.code ?? null}
            onValueChange={(code) => {
              const method = state.methods.find((entry) => entry.code === code);
              if (method) chooseMethod(state, method);
            }}
          >
            {state.methods.map((method) => (
              <SegmentedControlItem key={method.id} value={method.code}>
                {method.name}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <NewMethod state={state} model={model} />
        </div>
      )}
    </div>
  );
}

function chooseMethod(state: PaymentFormState, method: PaymentFormState["methods"][number]): void {
  state.dispatch({
    type: "method",
    value: method.code,
    externalFinancing: method.allowsExternalInstallments,
  });
}

function NewMethod({
  state,
  model,
}: {
  state: PaymentFormState;
  model: PaymentMethodModel;
}): ReactElement {
  const { open, setOpen, create, close } = model;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && create.isPending) return;
        if (next) setOpen(true);
        else close();
      }}
    >
      <PopoverTrigger
        disabled={isLocked(state)}
        render={
          <Button type="button" size="sm" variant="ghost" aria-label={copyPt.payOtherMethod} />
        }
      >
        <Plus aria-hidden /> {copyPt.payOther}
      </PopoverTrigger>
      <PopoverContent size="sm" align="end" showArrow={false}>
        <NewPaymentMethodForm model={model} />
      </PopoverContent>
    </Popover>
  );
}

function NewPaymentMethodForm({ model }: { model: PaymentMethodModel }): ReactElement {
  const { submit, name, error, create, setName, setError } = model;
  return (
    <form noValidate onSubmit={submit} className="grid gap-2">
      <Field>
        <Label>{copyPt.payOtherMethod}</Label>
        <Input
          name="paymentMethodName"
          autoComplete="off"
          size="sm"
          maxLength={MAX_PAYMENT_METHOD_NAME_LENGTH}
          placeholder={copyPt.exampleTransfer}
          value={name}
          invalid={Boolean(error)}
          disabled={create.isPending}
          onChange={(event) => {
            setName(capitalizePaymentMethodName(event.target.value));
            setError("");
          }}
        />
        {error && <FieldError match>{error}</FieldError>}
      </Field>
      <Button type="submit" size="sm" loading={create.isPending}>
        {copyPt.add}
      </Button>
    </form>
  );
}
