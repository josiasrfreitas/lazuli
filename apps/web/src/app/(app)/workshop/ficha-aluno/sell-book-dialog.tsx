"use client";
import { useState, type ReactElement } from "react";
import {
  Button,
  CurrencyInput,
  DialogClose,
  Field,
  FieldDescription,
  Input,
  Label,
} from "@lazuli/ui";
import { SelectControl } from "~/features/classes/form-controls";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { soldBook, type BookGroup } from "./charges";
import { RecordDialog } from "./record-dialog";
import type { Scenario } from "./model";
import styles from "./finance.module.css";

const CATALOG = ["Connect 4", "Transitions 1", "Transitions 2", "Speed 1"];
const PRICE_CENTS = 42_000;
const COUNTS = [1, 2, 3, 4, 6];
const FIRST_DUE = "2027-01-10";

export type Sale = { name?: string };

/** Selling always creates the receivable; the method is chosen later, in "Receber". */
export function SellBookDialog({
  sale,
  scenario,
  onClose,
  onSold,
}: {
  sale: Sale | null;
  scenario: Scenario;
  onClose: () => void;
  onSold: (group: BookGroup) => void;
}): ReactElement {
  return (
    <RecordDialog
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
  const [firstDue, setFirstDue] = useState(FIRST_DUE);
  const [tried, setTried] = useState(false);
  const valid = name !== "" && cents !== null && cents > 0 && firstDue !== "";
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
      <Field>
        <Label>Primeiro vencimento</Label>
        <Input
          size="sm"
          type="date"
          value={firstDue}
          onChange={(event) => setFirstDue(event.target.value)}
        />
      </Field>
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
