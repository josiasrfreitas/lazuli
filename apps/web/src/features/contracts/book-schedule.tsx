"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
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
import type { ContractMaterialInput } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { bookQuote } from "./book-agreement";
import {
  hasCustomAmounts,
  initialScheduleLine,
  MAX_SCHEDULE_LINES,
  methodMix,
  scheduleIssue,
  scheduleView,
  withAmount,
  withCardInstallments,
  withLine,
  withLineCount,
  withMethod,
  withoutAmounts,
  withoutLine,
  withRate,
  type ScheduleLine,
  type ScheduleLineView,
} from "./book-schedule-model";
import type { SetupMaterial } from "./contract-setup-material";
import styles from "./material-plan.module.css";

type Prices = NonNullable<SetupMaterial["prices"]["data"]>;
type Methods = { code: string; name: string; allowsExternalInstallments: boolean }[];

type ScheduleProps = {
  terms: ContractMaterialInput;
  prices: Prices;
  firstDueDate: string;
  change: (terms: ContractMaterialInput) => void;
  label: string;
};

/** Receivables of one book: the school's installments, each with its own method and fee. */
export function BookSchedule({
  terms,
  prices,
  firstDueDate,
  change,
  label,
}: ScheduleProps): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery();
  const quote = bookQuote(terms, prices);
  const schedule = terms.schedule ?? [initialScheduleLine];
  const view = scheduleView({
    schedule,
    netCents: quote.net,
    anchor: terms.firstDueDate ?? firstDueDate,
    methods: methods.data,
    rates: prices.cardFeeRates,
  });
  const setSchedule = (next: ScheduleLine[]): void => change({ ...terms, schedule: next });
  if (quote.net <= 0)
    return <p className={styles.quiet}>Bolsa integral: este livro não gera cobrança.</p>;
  return (
    <div className={styles.schedule}>
      <ScheduleHeading
        schedule={schedule}
        firstNetCents={view[0]?.netCents ?? 0}
        netCents={quote.net}
        setSchedule={setSchedule}
      />
      <ScheduleTable
        label={label}
        view={view}
        methods={methods.data ?? []}
        rates={prices.cardFeeRates}
        edit={scheduleEdits({ terms, schedule, netCents: quote.net }, change)}
      />
      <ScheduleAlerts issue={scheduleIssue(schedule, quote.net)} methodsFailed={methods.isError} />
      <div className={styles.scheduleFooter}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={schedule.length >= MAX_SCHEDULE_LINES}
          onClick={() => setSchedule(withLineCount(schedule, schedule.length + 1))}
        >
          <Plus aria-hidden="true" /> Adicionar parcela
        </Button>
        {(view.length > 1 || view.some((row) => row.totalCents !== row.netCents)) && (
          <ScheduleTotals view={view} />
        )}
      </div>
    </div>
  );
}

function scheduleEdits(
  {
    terms,
    schedule,
    netCents,
  }: { terms: ContractMaterialInput; schedule: ScheduleLine[]; netCents: number },
  change: (terms: ContractMaterialInput) => void,
): RowEdits {
  const setSchedule = (next: ScheduleLine[]): void => change({ ...terms, schedule: next });
  return {
    line: (index, line) => setSchedule(withLine(schedule, { index, line })),
    // The first due date anchors the plan; later ones are stored per receivable.
    due: (index, due) => {
      if (index === 0) return change({ ...terms, firstDueDate: due });
      const line = { ...(schedule[index] ?? initialScheduleLine), dueDate: due };
      setSchedule(withLine(schedule, { index, line }));
    },
    amount: (index, amountCents) =>
      setSchedule(withAmount(schedule, { index, amountCents, netCents })),
    remove: (index) => setSchedule(withoutLine(schedule, index)),
  };
}

function ScheduleAlerts({
  issue,
  methodsFailed,
}: {
  issue: string;
  methodsFailed: boolean;
}): ReactElement {
  return (
    <>
      {issue && (
        <p role="alert" className={styles.issue}>
          {issue}
        </p>
      )}
      {methodsFailed && (
        <p role="alert" className={styles.issue}>
          Não foi possível carregar as formas de pagamento.
        </p>
      )}
    </>
  );
}

function ScheduleHeading({
  schedule,
  firstNetCents,
  netCents,
  setSchedule,
}: {
  schedule: ScheduleLine[];
  firstNetCents: number;
  netCents: number;
  setSchedule: (next: ScheduleLine[]) => void;
}): ReactElement {
  const custom = hasCustomAmounts(schedule);
  return (
    <div className={styles.scheduleHeading}>
      <h4>{schedule.length === 1 ? "Pagamento único" : `${schedule.length} parcelas da escola`}</h4>
      {schedule.length > 1 && (
        <Button
          type="button"
          variant="text"
          size="inline"
          onClick={() =>
            setSchedule(
              custom
                ? withoutAmounts(schedule)
                : withAmount(schedule, { index: 0, amountCents: firstNetCents, netCents }),
            )
          }
        >
          {custom ? "Dividir igual" : "Ajustar valores"}
        </Button>
      )}
    </div>
  );
}

type RowEdits = {
  line: (index: number, line: ScheduleLine) => void;
  due: (index: number, due: string) => void;
  amount: (index: number, amountCents: number) => void;
  remove: (index: number) => void;
};

function ScheduleTable({
  label,
  view,
  methods,
  rates,
  edit,
}: {
  label: string;
  view: ScheduleLineView[];
  methods: Methods;
  rates: Record<string, number>;
  edit: RowEdits;
}): ReactElement {
  const custom = hasCustomAmounts(view.map((row) => row.line));
  return (
    <div role="table" aria-label={`Parcelas de ${label}`} className={styles.lines}>
      <div role="row" className={styles.columns}>
        <span role="columnheader">Vencimento</span>
        <span role="columnheader">Escola recebe</span>
        <span role="columnheader">Forma</span>
        <span role="columnheader">No cartão</span>
        <span role="columnheader">Taxa</span>
        <span role="columnheader">Aluno paga</span>
        <span role="columnheader" className="sr-only">
          Remover
        </span>
      </div>
      {view.map((row, index) => (
        <ScheduleRow
          key={index}
          row={row}
          place={{ index, count: view.length, custom }}
          options={{ methods, rates }}
          edit={edit}
        />
      ))}
    </div>
  );
}

function ScheduleTotals({ view }: { view: ScheduleLineView[] }): ReactElement {
  const net = view.reduce((sum, row) => sum + row.netCents, 0);
  const totals = view.map((row) => row.totalCents);
  const complete = totals.every((value) => value !== null);
  const total = totals.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return (
    <dl className={styles.totals}>
      <div>
        <dt>Escola recebe</dt>
        <dd>{money(net)}</dd>
      </div>
      <div>
        <dt>Taxas</dt>
        <dd>{complete ? money(total - net) : "—"}</dd>
      </div>
      <div data-emphasis>
        <dt>Aluno paga</dt>
        <dd>{complete ? money(total) : "Confira as taxas"}</dd>
      </div>
    </dl>
  );
}

type RowPlace = { index: number; count: number; custom: boolean };
type RowOptions = { methods: Methods; rates: Record<string, number> };

function ScheduleRow({
  row,
  place,
  options,
  edit,
}: {
  row: ScheduleLineView;
  place: RowPlace;
  options: RowOptions;
  edit: RowEdits;
}): ReactElement {
  const { index, count, custom } = place;
  const position = count > 1 ? ` da parcela ${index + 1}` : "";
  const { line } = row;
  const onLine = (next: ScheduleLine): void => edit.line(index, next);
  return (
    <div role="row" className={styles.line}>
      <Cell label="Vencimento">
        <Input
          type="date"
          size="compact-responsive"
          aria-label={`Vencimento${position}`}
          value={row.due}
          onChange={(event) => edit.due(index, event.target.value)}
        />
      </Cell>
      <Cell label="Escola recebe">
        <AmountCell
          label={`Valor${position}`}
          netCents={row.netCents}
          editable={custom && index < count - 1}
          derived={custom}
          onChange={(amountCents) => edit.amount(index, amountCents)}
        />
      </Cell>
      <Cell label="Forma">
        <MethodSelect
          label={`Forma${position}`}
          methods={options.methods}
          value={line.method}
          onChange={(method) => onLine(withMethod(line, method))}
        />
      </Cell>
      <Cell label="No cartão">
        {row.card ? (
          <CardInstallmentsSelect
            label={`Vezes no cartão${position}`}
            rates={options.rates}
            value={line.externalInstallments}
            onChange={(times) => onLine(withCardInstallments(line, times))}
          />
        ) : (
          <span className={styles.quiet}>À vista</span>
        )}
      </Cell>
      <Cell label="Taxa">
        <RateInput
          label={`Taxa${position}`}
          value={line.cardFeePct}
          fallback={row.defaultRate}
          onChange={(rate) => onLine(withRate(line, rate))}
        />
      </Cell>
      <Cell label="Aluno paga">
        <StudentPays row={row} />
      </Cell>
      <div role="cell" className={styles.removeCell}>
        {count > 1 && <RemoveLine index={index} onRemove={() => edit.remove(index)} />}
      </div>
    </div>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div role="cell" className={styles.cell}>
      <span className={styles.cellLabel}>{label}</span>
      {children}
    </div>
  );
}

function RemoveLine({ index, onRemove }: { index: number; onRemove: () => void }): ReactElement {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Remover parcela ${index + 1}`}
      onClick={onRemove}
    >
      <X aria-hidden="true" />
    </Button>
  );
}

function AmountCell({
  label,
  netCents,
  editable,
  derived,
  onChange,
}: {
  label: string;
  netCents: number;
  editable: boolean;
  /** In a manual split, the last receivable shows the remainder instead of a field. */
  derived: boolean;
  onChange: (amountCents: number) => void;
}): ReactElement {
  if (editable)
    return (
      <CurrencyInput
        size="compact-responsive"
        aria-label={label}
        value={netCents}
        onValueChange={(value) => onChange(value ?? 0)}
      />
    );
  return (
    <span className={styles.amount} data-derived={derived || undefined}>
      {money(netCents)}
    </span>
  );
}

function MethodSelect({
  label,
  methods,
  value,
  onChange,
}: {
  label: string;
  methods: Methods;
  value: string;
  onChange: (method: string) => void;
}): ReactElement {
  return (
    <Select
      items={methods.map((method) => ({ value: method.code, label: method.name }))}
      value={value}
      onValueChange={(method) => method && onChange(method)}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue placeholder="Selecione" />
      </SelectTrigger>
      <SelectContent>
        {methods.map((method) => (
          <SelectItem key={method.code} value={method.code}>
            {method.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function CardInstallmentsSelect({
  label,
  rates,
  value,
  onChange,
}: {
  label: string;
  rates: Record<string, number>;
  value: number;
  onChange: (times: number) => void;
}): ReactElement {
  const counts = Object.keys(rates);
  return (
    <Select
      items={counts.map((count) => ({ value: count, label: `${count}×` }))}
      value={String(value)}
      onValueChange={(count) => count && onChange(Number(count))}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {counts.map((count) => (
          <SelectItem key={count} value={count}>
            {count}×
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StudentPays({ row }: { row: ScheduleLineView }): ReactElement {
  if (row.totalCents === null)
    return <span className={styles.issue}>Configure a taxa em Ajustes</span>;
  const fee = row.totalCents - row.netCents;
  const times = row.card && row.line.externalInstallments > 1;
  return (
    <span className={styles.pays}>
      <span className={styles.amount}>
        {money(row.totalCents)}
        {times && ` em ${row.line.externalInstallments}×`}
      </span>
      {fee > 0 && <small>taxa {money(fee)}</small>}
    </span>
  );
}

const MAX_RATE = 99.9999;

function RateInput({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: number | undefined;
  fallback: number | undefined;
  onChange: (value: number | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined ? "" : String(value).replace(".", ","));
  return (
    <div className={styles.rate}>
      <Input
        size="compact-responsive"
        inputMode="decimal"
        aria-label={`${label} (%)`}
        placeholder={fallback === undefined ? "—" : String(fallback).replace(".", ",")}
        value={shown}
        onChange={(event) => {
          const text = event.target.value.replace(".", ",");
          const number = Number(text.replace(",", "."));
          if (!/^\d{0,2}(?:,\d{0,4})?$/.test(text) || number > MAX_RATE) return;
          setDraft(text);
          onChange(text === "" ? undefined : number);
        }}
        onBlur={() => setDraft(null)}
      />
      <span aria-hidden="true">%</span>
    </div>
  );
}

/** One line for the review: how many receivables, which methods, and what the student pays. */
export function BookScheduleSummary({
  terms,
  prices,
  firstDueDate,
}: {
  terms: ContractMaterialInput;
  prices: Prices;
  firstDueDate: string;
}): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery();
  const quote = bookQuote(terms, prices);
  const schedule = terms.schedule ?? [initialScheduleLine];
  if (quote.net <= 0) return <span>Bolsa integral</span>;
  const view = scheduleView({
    schedule,
    netCents: quote.net,
    anchor: terms.firstDueDate ?? firstDueDate,
    methods: methods.data,
    rates: prices.cardFeeRates,
  });
  const totals = view.map((row) => row.totalCents);
  const total = totals.every((value) => value !== null)
    ? totals.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  const parts = [
    schedule.length === 1 ? "1 parcela" : `${schedule.length} parcelas`,
    methodMix(schedule, methods.data),
    view[0]?.due ? `a partir de ${formatDateOnlyBR(view[0].due)}` : "",
  ].filter(Boolean);
  return (
    <span>
      {parts.join(" · ")}
      {total !== null && total !== quote.net
        ? ` · aluno paga ${money(total)} (escola ${money(quote.net)})`
        : ` · ${money(quote.net)}`}
    </span>
  );
}
