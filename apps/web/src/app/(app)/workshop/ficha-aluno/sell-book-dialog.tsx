"use client";
import { useState, type ReactElement } from "react";
import {
  Button,
  CurrencyInput,
  DialogClose,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Label,
} from "@lazuli/ui";
import { CalendarDays } from "lucide-react";
import { CalendarDatePicker } from "~/features/class-records/calendar-date-picker";
import { SelectControl } from "~/features/classes/form-controls";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { soldBook, type BookGroup } from "./charges";
import { RecordDialog } from "./record-dialog";
import type { Scenario } from "./model";
import styles from "./finance.module.css";

const CATALOG = ["Connect 4", "Transitions 1", "Transitions 2", "Speed 1"];
const PRICE_CENTS = 42_000;
const COUNTS = [1, 2, 3, 4, 6];
const TODAY = "2026-12-15";
const FIRST_DUE = "2027-01-10";

export type Sale = { name?: string };

/** Selling always creates the receivable; the method is chosen later, in "Receber". */
export function SellBookDialog({
  sale,
  scenario,
  onClose,
  onSold,
  finalFocus,
}: {
  sale: Sale | null;
  scenario: Scenario;
  onClose: () => void;
  onSold: (group: BookGroup) => void;
  finalFocus?: () => HTMLElement | null;
}): ReactElement {
  return (
    <RecordDialog
      {...(finalFocus && { finalFocus })}
      open={sale !== null}
      title="Vender livro"
      description="Cria a cobrança na ficha. O pagamento é registrado depois, em Receber."
      onClose={onClose}
      footer={
        <>
          <DialogClose render={<Button variant="ghost" />}>Cancelar</DialogClose>
          <Button type="submit" form="vender-livro">
            Criar cobrança
          </Button>
        </>
      }
    >
      <SaleForm key={sale?.name} initial={sale?.name ?? ""} {...{ scenario, onSold }} />
    </RecordDialog>
  );
}

function SaleForm({
  initial,
  scenario,
  onSold,
}: {
  initial: string;
  scenario: Scenario;
  onSold: (group: BookGroup) => void;
}): ReactElement {
  const [name, setName] = useState(initial);
  const [cents, setCents] = useState<number | null>(PRICE_CENTS);
  const [count, setCount] = useState(1);
  const [dueText, setDueText] = useState(formatDateOnlyBR(FIRST_DUE));
  const firstDue = parseDateBR(dueText);
  const [tried, setTried] = useState(false);
  const valid = name !== "" && cents !== null && cents > 0 && firstDue !== null;
  const preview = valid ? soldBook(scenario, { name, cents, count, firstDue }) : null;
  return (
    <form
      id="vender-livro"
      className={styles.sale}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (preview) onSold(preview);
      }}
    >
      <SelectControl
        name="livro"
        label="Livro"
        value={name}
        onChange={setName}
        choices={CATALOG.map((value) => ({ value, label: value }))}
        error={tried && !name ? "Escolha o livro." : undefined}
      />
      <Field>
        <Label>Valor total</Label>
        <CurrencyInput size="sm" value={cents} onValueChange={setCents} invalid={tried && !cents} />
        <FieldDescription>Preço de tabela, pode ser ajustado.</FieldDescription>
      </Field>
      <SelectControl
        name="parcelas"
        label="Parcelas"
        value={String(count)}
        onChange={(value) => setCount(Number(value))}
        choices={COUNTS.map((value) => ({
          value: String(value),
          label: value === 1 ? "À vista" : `${value} parcelas`,
        }))}
      />
      <DueDateField value={dueText} invalid={tried && !firstDue} onChange={setDueText} />
      {preview && (
        <ol className={styles.salePreview} aria-label="Cobranças que serão criadas">
          {preview.rows.map((row) => (
            <li key={row.sequenceNumber}>
              <span>
                {row.sequenceNumber} de {row.scheduleTotal}
              </span>
              <span>{formatDateOnlyBR(row.dueDate)}</span>
              <strong>{money(row.originalAmountCents)}</strong>
            </li>
          ))}
        </ol>
      )}
    </form>
  );
}

/** The project's date field: typed dd/mm/aaaa, with the shared calendar at the end. */
function DueDateField({
  value,
  invalid,
  onChange,
}: {
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <Field>
      <Label>Primeiro vencimento</Label>
      <div className="relative">
        <Input
          size="sm"
          className="pr-9 font-numeric"
          placeholder="dd/mm/aaaa"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          value={value}
          invalid={invalid}
          onChange={(event) => onChange(maskDateBR(event.target.value))}
        />
        <div className="absolute inset-y-0 right-0 flex items-center">
          <CalendarDatePicker
            date={parseDateBR(value) ?? FIRST_DUE}
            today={TODAY}
            onChange={(date) => onChange(formatDateOnlyBR(date))}
            trigger={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Abrir calendário do primeiro vencimento"
              >
                <CalendarDays aria-hidden="true" />
              </Button>
            }
          />
        </div>
      </div>
      <FieldError match={invalid}>Informe uma data válida.</FieldError>
    </Field>
  );
}
