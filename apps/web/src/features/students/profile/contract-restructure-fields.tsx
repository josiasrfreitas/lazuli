"use client";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  Button,
  Checkbox,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import { formatMessage } from "../../../i18n/format-message";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import {
  newLine,
  withSelection,
  type DraftErrors,
  type DraftLine,
  type RestructureAction,
  type RestructureDraft,
  type ScheduleRow,
} from "./contract-restructure-model";
import styles from "./contract-restructure.module.css";

type Props = {
  rows: readonly ScheduleRow[];
  draft: RestructureDraft;
  errors: DraftErrors;
  endsOn: string | null;
  onChange: (next: RestructureDraft) => void;
};

/** The contract's tuition, the plan for the chosen installments, and any extra ones. */
export function RestructureFields(props: Props): ReactElement {
  const { draft, errors, onChange } = props;
  return (
    <>
      <InstallmentTable {...props} />
      {errors.selection && <FieldError match>{errors.selection}</FieldError>}
      {draft.selected.length > 0 && <SelectionPlan {...props} />}
      <section className={styles.section} aria-labelledby="restructure-added">
        <h3 id="restructure-added" className={styles.heading}>
          {copyPt.restructureExtraInstallments}
        </h3>
        <LineList
          prefix="added"
          lines={draft.added}
          errors={errors}
          amountPlaceholder="250,00"
          onChange={(added) => onChange({ ...draft, added })}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => onChange({ ...draft, added: [...draft.added, newLine()] })}
        >
          <Plus aria-hidden="true" /> {copyPt.addInstallment}
        </Button>
      </section>
      <EndsOnField {...props} />
    </>
  );
}

function InstallmentTable({ rows, draft, onChange }: Props): ReactElement {
  function toggle(id: string, on: boolean): void {
    const selected = on ? [...draft.selected, id] : draft.selected.filter((item) => item !== id);
    onChange(withSelection(draft, { selected, rows }));
  }
  return (
    <table className={styles.table} aria-label={copyPt.tuitionPayments}>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">{copyPt.select2}</span>
          </th>
          <th scope="col">{copyPt.installment}</th>
          <th scope="col">{copyPt.dueDate}</th>
          <th scope="col">{copyPt.amount}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const notes = rowNotes(row);
          const label = `${copyPt.installment} ${row.sequenceNumber} · ${formatDateOnlyBR(row.dueDate)}`;
          return (
            <tr
              key={row.installmentId}
              data-locked={row.waived || row.openPrincipalCents === 0 ? "" : undefined}
            >
              <td>
                <Checkbox
                  aria-label={label}
                  checked={draft.selected.includes(row.installmentId)}
                  onCheckedChange={(checked) => toggle(row.installmentId, checked === true)}
                />
              </td>
              <td>{row.sequenceNumber}</td>
              <td>{formatDateOnlyBR(row.dueDate)}</td>
              <td className={styles.amount}>
                {money(row.amountCents)}
                {notes.map((note) => (
                  <span key={note} className={styles.locked}>
                    {note}
                  </span>
                ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What sets a row apart from its agreed amount: waiver, payment, and charges kept separately. */
function rowNotes(row: ScheduleRow): string[] {
  if (row.waived) return [copyPt.waivedFeminine];
  const notes: string[] = [];
  if (row.paidCents > 0) notes.push(copyPt.restructureLockedPaid);
  if (row.paidCents > 0 && row.openPrincipalCents > 0)
    notes.push(formatMessage(copyPt.formatRestructureOpen, money(row.openPrincipalCents)));
  if (row.chargesCents > 0)
    notes.push(formatMessage(copyPt.formatRestructureCharges, money(row.chargesCents)));
  return notes;
}

function SelectionPlan({ rows, draft, errors, onChange }: Props): ReactElement {
  const chosen = rows.filter((row) => draft.selected.includes(row.installmentId));
  const open = chosen.reduce((sum, row) => sum + row.openPrincipalCents, 0);
  const charges = chosen.reduce((sum, row) => sum + row.chargesCents, 0);
  return (
    <section className={styles.section} aria-labelledby="restructure-plan">
      <h3 id="restructure-plan" className={styles.heading}>
        {draft.selected.length === 1
          ? copyPt.restructureOneSelected
          : `${draft.selected.length} ${copyPt.restructureManySelected}`}{" "}
        · {money(open)}
      </h3>
      {charges > 0 && (
        <p className={styles.hint}>
          {formatMessage(copyPt.formatRestructureChargesApart, money(charges))}
        </p>
      )}
      <SegmentedControl
        size="sm"
        aria-label={copyPt.restructureWhatHappens}
        value={draft.action}
        onValueChange={(next) => {
          if (next) onChange({ ...draft, action: next as RestructureAction });
        }}
      >
        <SegmentedControlItem value="redistribute">
          {copyPt.restructureRedistribute}
        </SegmentedControlItem>
        <SegmentedControlItem value="shift">{copyPt.restructureShift}</SegmentedControlItem>
        <SegmentedControlItem value="remove">{copyPt.restructureRemove}</SegmentedControlItem>
      </SegmentedControl>
      {draft.action === "shift" && (
        <ShiftFields draft={draft} errors={errors} onChange={onChange} />
      )}
      {draft.action === "remove" && <p className={styles.hint}>{copyPt.restructureRemoveHint}</p>}
      {draft.action === "redistribute" && (
        <>
          <p className={styles.hint}>{copyPt.restructureRedistributeHint}</p>
          <LineList
            prefix="lines"
            lines={draft.lines}
            errors={errors}
            amountPlaceholder={copyPt.restructureAutomatic}
            onChange={(lines) => onChange({ ...draft, lines })}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => onChange({ ...draft, lines: [...draft.lines, newLine()] })}
          >
            <Plus aria-hidden="true" /> {copyPt.restructureAddDate}
          </Button>
        </>
      )}
    </section>
  );
}

function ShiftFields({
  draft,
  errors,
  onChange,
}: Pick<Props, "draft" | "errors" | "onChange">): ReactElement {
  const { shift } = draft;
  const fields = [
    { name: "months" as const, label: copyPt.restructureShiftMonths },
    { name: "dueDay" as const, label: copyPt.restructureShiftDay },
  ];
  return (
    <>
      <p className={styles.hint}>{copyPt.restructureShiftHint}</p>
      <div className={styles.shift}>
        {fields.map(({ name, label }) => (
          <Field key={name} render={<div className={styles.endsOn} />}>
            <Label htmlFor={`restructure-shift-${name}`}>{label}</Label>
            <Input
              id={`restructure-shift-${name}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              size="compact-responsive"
              invalid={Boolean(errors.shift)}
              value={shift[name]}
              onChange={(event) =>
                onChange({ ...draft, shift: { ...shift, [name]: event.target.value } })
              }
            />
          </Field>
        ))}
      </div>
      {errors.shift && <FieldError match>{errors.shift}</FieldError>}
    </>
  );
}

function LineList({
  prefix,
  lines,
  errors,
  amountPlaceholder,
  onChange,
}: {
  prefix: "lines" | "added";
  lines: readonly DraftLine[];
  errors: DraftErrors;
  amountPlaceholder: string;
  onChange: (next: DraftLine[]) => void;
}): ReactElement | null {
  if (lines.length === 0) return null;
  function update(key: string, patch: Partial<DraftLine>): void {
    onChange(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }
  return (
    <ol className={styles.lines}>
      {lines.map((line, index) => {
        const error = errors[`${prefix}.${line.key}`];
        const id = `${prefix}-${line.key}`;
        return (
          <li key={line.key} className={styles.line}>
            <Field render={<div className={styles.lineField} />}>
              <Label htmlFor={`${id}-date`} className="sr-only">
                {copyPt.dueDate} {index + 1}
              </Label>
              <Input
                id={`${id}-date`}
                type="date"
                size="compact-responsive"
                invalid={Boolean(error)}
                value={line.dueDate}
                onChange={(event) => update(line.key, { dueDate: event.target.value })}
              />
            </Field>
            <Field render={<div className={styles.lineField} />}>
              <Label htmlFor={`${id}-amount`} className="sr-only">
                {copyPt.amount} {index + 1} (R$)
              </Label>
              <Input
                id={`${id}-amount`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                size="compact-responsive"
                placeholder={amountPlaceholder}
                disabled={line.dateOnly}
                invalid={Boolean(error)}
                value={line.amount}
                onChange={(event) => update(line.key, { amount: event.target.value })}
              />
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={line.dateOnly}
              aria-label={`${copyPt.restructureRemoveLine} ${index + 1}`}
              onClick={() => onChange(lines.filter((item) => item.key !== line.key))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
            {error && (
              <div className={styles.lineError}>
                <FieldError match>{error}</FieldError>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function EndsOnField({ draft, errors, endsOn, onChange }: Props): ReactElement {
  return (
    <Field render={<div className={styles.endsOn} />}>
      <Label htmlFor="restructure-ends-on">{copyPt.restructureEndsOn}</Label>
      <Input
        id="restructure-ends-on"
        type="date"
        size="compact-responsive"
        min={endsOn ?? undefined}
        invalid={Boolean(errors.endsOn)}
        value={draft.endsOn || endsOn || ""}
        onChange={(event) => onChange({ ...draft, endsOn: event.target.value })}
      />
      <FieldError match={Boolean(errors.endsOn)}>{errors.endsOn}</FieldError>
    </Field>
  );
}
