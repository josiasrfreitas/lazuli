"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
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
  plannedScheduleLine,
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
  withPlannedMethod,
  withRate,
  type ScheduleLine,
  type ScheduleLineView,
} from "./book-schedule-model";
import type { SetupMaterial } from "./contract-setup-material";
import styles from "./material-plan.module.css";

/** Select value for a line whose method is chosen when the payment is registered. */
const AT_PAYMENT = "at-payment";

type Prices = NonNullable<SetupMaterial["prices"]["data"]>;
type Methods = { code: string; name: string; allowsExternalInstallments: boolean }[];

type ScheduleProps = {
  terms: ContractMaterialInput;
  prices: Prices;
  firstDueDate: string;
  change: (terms: ContractMaterialInput) => void;
  label: string;
  /** Plan the receivable only: nominal value, optional method, no card terms or fees. */
  planOnly?: boolean;
};

function scheduleFor(terms: ContractMaterialInput, planOnly: boolean): ScheduleLine[] {
  return terms.schedule ?? [planOnly ? plannedScheduleLine : initialScheduleLine];
}

function showTotals(view: ScheduleLineView[], planOnly: boolean): boolean {
  return !planOnly && (view.length > 1 || view.some((row) => row.totalCents !== row.netCents));
}

/** Receivables of one book: the school's installments, each with its own method and fee. */
export function BookSchedule({
  terms,
  prices,
  firstDueDate,
  change,
  label,
  planOnly = false,
}: ScheduleProps): ReactElement {
  const methods = trpc.finance.paymentMethods.useQuery();
  const quote = bookQuote(terms, prices);
  const schedule = scheduleFor(terms, planOnly);
  const view = scheduleView({
    schedule,
    netCents: quote.net,
    anchor: terms.firstDueDate ?? firstDueDate,
    methods: methods.data,
    rates: prices.cardFeeRates,
  });
  const setSchedule = (next: ScheduleLine[]): void => change({ ...terms, schedule: next });
  if (quote.net <= 0)
    return <p className={styles.quiet}>{copyPt.fullScholarshipThereIsNoChargeForThisBook}</p>;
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
        planOnly={planOnly}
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
          <Plus aria-hidden="true" /> {copyPt.addInstallment}
        </Button>
        {showTotals(view, planOnly) && <ScheduleTotals view={view} />}
      </div>
      {planOnly && <p className={styles.quiet}>{copyPt.receivableIsOnlyAPlan}</p>}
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
          {copyPt.couldNotLoadPaymentForms}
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
      <h4>
        {schedule.length === 1
          ? copyPt.oneTimePayment
          : formatMessage(copyPt.formatSchoolInstallments, schedule.length)}
      </h4>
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
          {custom ? copyPt.splitEqually : copyPt.adjustAmounts}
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
  planOnly,
  edit,
}: {
  label: string;
  view: ScheduleLineView[];
  methods: Methods;
  rates: Record<string, number>;
  planOnly: boolean;
  edit: RowEdits;
}): ReactElement {
  const custom = hasCustomAmounts(view.map((row) => row.line));
  return (
    <div
      role="table"
      aria-label={formatMessage(copyPt.formatInstallmentsOf, label)}
      className={styles.lines}
      data-plan={planOnly || undefined}
    >
      <div role="row" className={styles.columns}>
        <span role="columnheader">{copyPt.dueDate}</span>
        <span role="columnheader">{planOnly ? copyPt.amount : copyPt.schoolReceives}</span>
        <span role="columnheader">{copyPt.form}</span>
        {!planOnly && (
          <>
            <span role="columnheader">{copyPt.byCard}</span>
            <span role="columnheader">{copyPt.fee}</span>
            <span role="columnheader">{copyPt.studentPays}</span>
          </>
        )}
        <span role="columnheader" className="sr-only">
          {copyPt.remove}
        </span>
      </div>
      {view.map((row, index) => (
        <ScheduleRow
          key={index}
          row={row}
          place={{ index, count: view.length, custom }}
          options={{ methods, rates, planOnly }}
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
        <dt>{copyPt.schoolReceives}</dt>
        <dd>{money(net)}</dd>
      </div>
      <div>
        <dt>{copyPt.feesLabelAlt}</dt>
        <dd>{complete ? money(total - net) : "—"}</dd>
      </div>
      <div data-emphasis>
        <dt>{copyPt.studentPays}</dt>
        <dd>{complete ? money(total) : copyPt.checkTheFees}</dd>
      </div>
    </dl>
  );
}

type RowPlace = { index: number; count: number; custom: boolean };
type RowOptions = { methods: Methods; rates: Record<string, number>; planOnly: boolean };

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
  const position = count > 1 ? formatMessage(copyPt.formatOfInstallment, index + 1) : "";
  const { line } = row;
  const onLine = (next: ScheduleLine): void => edit.line(index, next);
  return (
    <div role="row" className={styles.line}>
      <Cell label={copyPt.dueDate}>
        <Input
          type="date"
          size="compact-responsive"
          aria-label={`Vencimento${position}`}
          value={row.due}
          onChange={(event) => edit.due(index, event.target.value)}
        />
      </Cell>
      <Cell label={options.planOnly ? copyPt.amount : copyPt.schoolReceives}>
        <AmountCell
          label={`Valor${position}`}
          netCents={row.netCents}
          editable={custom && index < count - 1}
          derived={custom}
          onChange={(amountCents) => edit.amount(index, amountCents)}
        />
      </Cell>
      <Cell label={copyPt.form}>
        <MethodSelect
          label={`Forma${position}`}
          methods={options.methods}
          value={line.method}
          optional={options.planOnly}
          onChange={(method) => {
            if (options.planOnly) onLine(withPlannedMethod(line, method));
            else onLine(method ? withMethod(line, method) : line);
          }}
        />
      </Cell>
      {!options.planOnly && (
        <CardTerms row={row} position={position} options={options} onLine={onLine} />
      )}
      <div role="cell" className={styles.removeCell}>
        {count > 1 && <RemoveLine index={index} onRemove={() => edit.remove(index)} />}
      </div>
    </div>
  );
}

function CardTerms({
  row,
  position,
  options,
  onLine,
}: {
  row: ScheduleLineView;
  position: string;
  options: RowOptions;
  onLine: (next: ScheduleLine) => void;
}): ReactElement {
  const { line } = row;
  return (
    <>
      <Cell label={copyPt.byCard}>
        {row.card ? (
          <CardInstallmentsSelect
            label={formatMessage(copyPt.formatCardInstallments, position)}
            rates={options.rates}
            value={line.externalInstallments}
            onChange={(times) => onLine(withCardInstallments(line, times))}
          />
        ) : (
          <span className={styles.quiet}>{copyPt.upfront}</span>
        )}
      </Cell>
      <Cell label={copyPt.fee}>
        <RateInput
          label={`Taxa${position}`}
          value={line.cardFeePct}
          fallback={row.defaultRate}
          onChange={(rate) => onLine(withRate(line, rate))}
        />
      </Cell>
      <Cell label={copyPt.studentPays}>
        <StudentPays row={row} />
      </Cell>
    </>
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
      aria-label={formatMessage(copyPt.formatRemoveInstallment, index + 1)}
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
  optional = false,
  onChange,
}: {
  label: string;
  methods: Methods;
  value: string | undefined;
  /** Offers "Definir no pagamento", which leaves the method to the payment. */
  optional?: boolean;
  onChange: (method?: string) => void;
}): ReactElement {
  const items = methods.map((method) => ({ value: method.code, label: method.name }));
  return (
    <Select
      items={optional ? [{ value: AT_PAYMENT, label: copyPt.chooseAtPayment }, ...items] : items}
      value={value ?? (optional ? AT_PAYMENT : null)}
      onValueChange={(method) => {
        if (method === AT_PAYMENT) onChange();
        else if (method) onChange(method);
      }}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue placeholder={copyPt.select} />
      </SelectTrigger>
      <SelectContent>
        {optional && <SelectItem value={AT_PAYMENT}>{copyPt.chooseAtPayment}</SelectItem>}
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
    return <span className={styles.issue}>{copyPt.setTheFeeInSettings}</span>;
  const fee = row.totalCents - row.netCents;
  const times = row.card && row.line.externalInstallments > 1;
  return (
    <span className={styles.pays}>
      <span className={styles.amount}>
        {money(row.totalCents)}
        {times && formatMessage(copyPt.formatInInstallments, row.line.externalInstallments)}
      </span>
      {fee > 0 && (
        <small>
          {copyPt.feeLabel} {money(fee)}
        </small>
      )}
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
  if (quote.net <= 0) return <span>{copyPt.fullScholarship}</span>;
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
    schedule.length === 1 ? "1 parcela" : formatMessage(copyPt.formatInstallments, schedule.length),
    methodMix(schedule, methods.data),
    view[0]?.due ? formatMessage(copyPt.formatStarting2, formatDateOnlyBR(view[0].due)) : "",
  ].filter(Boolean);
  return (
    <span>
      {parts.join(" · ")}
      {total !== null && total !== quote.net
        ? formatMessage(copyPt.formatStudentPaysSchool, money(total), money(quote.net))
        : ` · ${money(quote.net)}`}
    </span>
  );
}
