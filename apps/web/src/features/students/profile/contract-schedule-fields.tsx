"use client";
import { useState, type ReactElement } from "react";
import { CalendarPlus, Plus, Trash2 } from "lucide-react";
import { Button, Field, IconAction, Label } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import {
  addLine,
  inOrder,
  isDateOnly,
  lacksAmount,
  moveDue,
  postponeOpen,
  resultingEnd,
  scheduleShift,
  type ScheduleLine,
  type ScheduleRow,
  type ScheduleSource,
} from "./contract-schedule-model";
import { KeptInPlace } from "./contract-restructure-review";
import { RemakeInstallments } from "./contract-remake";
import { DateField } from "./date-field";
import { MoneyField } from "./money-field";
import styles from "./contract-schedule.module.css";

/** Up to this many settled installments stay in view. */
const MOST_SETTLED = 2;

type Props = {
  lines: ScheduleLine[];
  source: ScheduleSource;
  /** Typed by hand; null follows the last installment. */
  endsOn: string | null;
  today: string;
  tried: boolean;
  onLines: (lines: ScheduleLine[]) => void;
  onEndsOn: (iso: string) => void;
};

function Tools({
  lines,
  source,
  endsOn,
  today,
  onEndsOn,
  onApply,
}: Pick<Props, "lines" | "source" | "endsOn" | "today" | "onEndsOn"> & {
  onApply: (lines: ScheduleLine[]) => void;
}): ReactElement {
  return (
    <div className={styles.tools}>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => onApply(postponeOpen(lines, source))}
      >
        <CalendarPlus aria-hidden="true" /> {copyPt.schedulePostponeMonth}
      </Button>
      {source.orderId && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onApply(addLine(lines, today))}
        >
          <Plus aria-hidden="true" /> {copyPt.addInstallment}
        </Button>
      )}
      <RemakeInstallments {...{ lines, today }} onLines={onApply} />
      {source.endsOn && (
        <Field name="contract-ends-on" render={<div className={styles.end} />}>
          <Label htmlFor="contract-ends-on">{copyPt.restructureEndsOn}</Label>
          <DateField
            id="contract-ends-on"
            value={endsOn ?? resultingEnd(lines, source)}
            today={today}
            onChange={onEndsOn}
          />
        </Field>
      )}
    </div>
  );
}

/** The others went along with the date just typed; one press holds them back. */
function Followed({ onOnlyThis }: { onOnlyThis: () => void }): ReactElement {
  return (
    <p className={styles.cascade} role="status">
      <span>{copyPt.scheduleFollowed}</span>
      <Button type="button" size="sm" variant="secondary" onClick={onOnlyThis}>
        {copyPt.scheduleOnlyThis}
      </Button>
    </p>
  );
}

/** Every installment of the contract, changed where it is. */
export function ScheduleFields(props: Props): ReactElement {
  const { lines, source, endsOn, today, onLines } = props;
  /** The schedule before the last date typed, so "Só esta" can hold the others back. */
  const [cascade, setCascade] = useState<{ key: string; before: ScheduleLine[] } | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  const ordered = inOrder(lines);
  // What was paid only fills the screen; it opens when a past date needs a correction.
  const settled = ordered.filter((line) => line.before && isDateOnly(line.before));
  const folded = !showSettled && settled.length > MOST_SETTLED && settled.length < ordered.length;
  const changed = cascade && lines.find((line) => line.key === cascade.key);
  function apply(next: ScheduleLine[]): void {
    setCascade(null);
    onLines(next);
  }
  function move(key: string, dueDate: string): void {
    const next = moveDue(lines, { key, dueDate, dueDay: source.dueDay });
    const others = next.some(
      (line) =>
        line.key !== key && line.dueDate !== lines.find((row) => row.key === line.key)?.dueDate,
    );
    onLines(next);
    setCascade(others ? { key, before: lines } : null);
  }
  return (
    <div className={styles.schedule}>
      <Tools {...{ lines, source, endsOn, today }} onApply={apply} onEndsOn={props.onEndsOn} />
      {cascade && changed && (
        <Followed
          onOnlyThis={() => {
            const { dueDate } = changed;
            const { dueDay } = source;
            apply(moveDue(cascade.before, { key: cascade.key, dueDate, onlyThis: true, dueDay }));
          }}
        />
      )}
      <KeptInPlace
        rows={(scheduleShift(lines, source)?.kept ?? []).map((row) => ({
          sequenceNumber: row.sequenceNumber,
          reason: row.kept!,
        }))}
      />
      {ordered.length === 0 ? (
        <p className={styles.empty}>{copyPt.scheduleNoInstallments}</p>
      ) : (
        <ol className={styles.lines} aria-label={copyPt.tuitionPayments}>
          {folded && (
            <li className={styles.settled}>
              {formatMessage(copyPt.formatScheduleSettled, settled.length)}
              <Button type="button" size="sm" variant="link" onClick={() => setShowSettled(true)}>
                {copyPt.show}
              </Button>
            </li>
          )}
          {ordered.map((line, index) =>
            folded && settled.includes(line) ? null : (
              <Line
                key={line.key}
                {...{ line, today }}
                place={index + 1}
                total={ordered.length}
                tried={props.tried}
                onMove={(dueDate) => move(line.key, dueDate)}
                onCents={(cents) =>
                  onLines(lines.map((row) => (row.key === line.key ? { ...row, cents } : row)))
                }
                onRemove={() => apply(lines.filter((row) => row.key !== line.key))}
              />
            ),
          )}
        </ol>
      )}
    </div>
  );
}

function Line({
  line,
  place,
  total,
  today,
  tried,
  onMove,
  onCents,
  onRemove,
}: {
  line: ScheduleLine;
  place: number;
  total: number;
  today: string;
  tried: boolean;
  onMove: (dueDate: string) => void;
  onCents: (cents: number | null) => void;
  onRemove: () => void;
}): ReactElement {
  const { before, dueDate, cents, key } = line;
  const locked = Boolean(before && isDateOnly(before));
  const lacking = tried && lacksAmount(line);
  return (
    <li className={styles.line} data-changed={isChanged(line) || undefined}>
      <span className={styles.place}>{formatMessage(copyPt.formatOf3, place, total)}</span>
      <DateField
        id={`due-${key}`}
        label={formatMessage(copyPt.formatScheduleDue, place)}
        value={dueDate}
        today={today}
        onChange={onMove}
      />
      {locked ? (
        <span className={styles.amount}>{money(cents ?? 0)}</span>
      ) : (
        <MoneyField
          size="sm"
          name={`amount-${key}`}
          aria-label={formatMessage(copyPt.formatScheduleAmount, place)}
          value={cents}
          invalid={lacking}
          onValueChange={onCents}
        />
      )}
      {lacking ? (
        <span className={styles.missing} role="alert">
          {copyPt.scheduleAmountMissing}
        </span>
      ) : (
        <span className={styles.note}>{before ? rowNote(before) : copyPt.scheduleNew}</span>
      )}
      {!locked && (
        <IconAction
          type="button"
          icon={<Trash2 aria-hidden="true" />}
          label={formatMessage(copyPt.formatScheduleRemove, place)}
          onClick={onRemove}
        />
      )}
    </li>
  );
}

function isChanged({ before, dueDate, cents }: ScheduleLine): boolean {
  if (!before) return true;
  return dueDate !== before.dueDate || (!isDateOnly(before) && cents !== before.openPrincipalCents);
}

/** What sets a row apart from its agreed amount: waiver, payment, and charges kept separately. */
function rowNote(row: ScheduleRow): string {
  if (row.waived) return copyPt.waivedFeminine;
  if (row.paidCents > 0)
    return row.openPrincipalCents > 0
      ? formatMessage(copyPt.formatOutstanding, money(row.openPrincipalCents))
      : formatMessage(copyPt.formatRowPaid, money(row.paidCents));
  return row.chargesCents > 0
    ? formatMessage(copyPt.formatRestructureCharges, money(row.chargesCents))
    : "";
}
