"use client";

import {
  Button,
  CurrencyInput,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { useState, type ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { PaymentMethodOption } from "../book-schedule-model";
import styles from "./book-rows.module.css";
import {
  withDueDate,
  withEvenSplit,
  withInstallmentAmount,
  withMethod,
  type BookView,
  type ContractBook,
} from "./book-rows-model";

/** From here on the installments read down two columns. */
const LONG_PLAN = 4;
/** Select value for an installment whose method is chosen when the payment is registered. */
const AT_PAYMENT = "at-payment";

type InstallmentsProps = {
  book: ContractBook;
  view: BookView;
  methods: readonly PaymentMethodOption[];
  onChange: (book: ContractBook) => void;
};

/** A typed date: what is on the field stays there until it is a whole date. */
function DueInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (due: string) => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      aria-label={label}
      autoComplete="off"
      inputMode="numeric"
      invalid={typed !== null && parseDateBR(typed) === null}
      name="bookDueDate"
      onBlur={() => {
        if (typed !== null && parseDateBR(typed) !== null) setTyped(null);
      }}
      onChange={(event) => {
        const text = maskDateBR(event.target.value);
        setTyped(text);
        onChange(parseDateBR(text) ?? "");
      }}
      placeholder={copyPt.ddMmYyyyLabel}
      size="sm"
      value={typed ?? (value ? formatDateOnlyBR(value) : "")}
    />
  );
}

function MethodSelect({
  label,
  value,
  methods,
  onChange,
}: {
  label: string;
  value: string | undefined;
  methods: readonly PaymentMethodOption[];
  onChange: (method: string | undefined) => void;
}): ReactElement {
  const options = [
    { value: AT_PAYMENT, label: copyPt.chooseAtPayment },
    ...methods.map((method) => ({ value: method.code, label: method.name })),
  ];
  return (
    <Select
      items={options}
      onValueChange={(next) => onChange(next === AT_PAYMENT || !next ? undefined : next)}
      value={value ?? AT_PAYMENT}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function InstallmentRow({
  book,
  view,
  methods,
  index,
  onChange,
}: InstallmentsProps & { index: number }): ReactElement | null {
  const row = view.lines[index];
  if (!row) return null;
  const name = formatMessage(copyPt.formatInstallment3, index + 1);
  const closes = index === view.lines.length - 1;
  const amountLabel = formatMessage(copyPt.formatAmountOf, name);
  return (
    <li>
      <span aria-hidden="true">{index + 1}ª</span>
      <DueInput
        label={formatMessage(copyPt.formatDueDateOf, name)}
        onChange={(due) => onChange(withDueDate(book, { index, due }))}
        value={row.due}
      />
      {closes ? (
        <output aria-label={amountLabel} title={copyPt.completesThePriceOfTheBook}>
          <span className={motion.value} key={row.netCents}>
            {money(row.netCents)}
          </span>
          {view.lines.length > 1 ? <small>{copyPt.completesTheTotal}</small> : null}
        </output>
      ) : (
        <CurrencyInput
          aria-label={amountLabel}
          autoComplete="off"
          name="bookInstallmentAmount"
          onValueChange={(cents) =>
            onChange(
              withInstallmentAmount(book, {
                index,
                amountCents: cents ?? 0,
                netCents: view.netCents,
              }),
            )
          }
          placeholder={copyPt.r000}
          size="sm"
          value={row.netCents}
        />
      )}
      <MethodSelect
        label={formatMessage(copyPt.formatPaymentMethodOf, name)}
        methods={methods}
        onChange={(method) => onChange(withMethod(book, { index, method }))}
        value={row.line.method}
      />
    </li>
  );
}

/** The dates, amounts and intended methods of one book. The last amount always closes the total. */
export function Installments(props: InstallmentsProps): ReactElement {
  const { book, view, onChange } = props;
  if (view.netCents <= 0)
    return <p className={styles.quiet}>{copyPt.fullScholarshipThereIsNoChargeForThisBook}</p>;
  return (
    <>
      <ol data-long={view.lines.length > LONG_PLAN || undefined}>
        {view.lines.map((_line, index) => (
          <InstallmentRow {...props} index={index} key={index} />
        ))}
      </ol>
      {view.custom && view.lines.length > 1 ? (
        <div className={motion.enter}>
          <Button
            onClick={() => onChange(withEvenSplit(book))}
            size="sm"
            type="button"
            variant="ghost"
          >
            {copyPt.splitEqually}
          </Button>
        </div>
      ) : null}
    </>
  );
}
