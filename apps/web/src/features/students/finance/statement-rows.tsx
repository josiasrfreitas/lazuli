"use client";
import { memo, useEffect, useRef, type ReactElement, type ReactNode, type RefObject } from "react";
import { Badge, Checkbox, InlineSkeleton, TableCell, TableRow } from "@lazuli/ui";
import { ChevronRight } from "lucide-react";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  chargeStatus,
  classNow,
  expectedOn,
  isPaid,
  owedToday,
  creditOf,
  receivedOf,
  sameFacts,
  type Charge,
  type LedgerEnrollment,
  type Place,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useActions } from "./store";
import { chargeLabel, enrollmentTitle, nameOf, pendingParts, plural } from "./texts";
import styles from "./statement.module.css";

export const COLUMNS = 6;
const WAITING_ROWS = 7;

/** A value that is only proposed is written in pencil until someone saves it. */
function Ink({ pencil, children }: { pencil: boolean; children: ReactNode }): ReactElement {
  return (
    <span className={styles.ink} data-pencil={pencil || undefined}>
      {children}
    </span>
  );
}

/** What is open beside the list, or over its end on a phone, is never out of sight. */
function useInSight(current: boolean): RefObject<HTMLTableRowElement | null> {
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (!current) return;
    const still = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [current]);
  return row;
}

function situation(
  charge: Charge,
  enrollment: LedgerEnrollment | undefined,
  today: string,
): { text: string; detail?: string } {
  switch (chargeStatus(charge, enrollment, today)) {
    case "canceled":
      return { text: copyPt.ledgerCanceled };
    case "partial": {
      const { total, lateFee, interest } = expectedOn(charge, enrollment, today);
      return {
        text: copyPt.ledgerPartial,
        detail: formatMessage(
          lateFee + interest > 0 ? copyPt.ledgerMissingWithInterest : copyPt.ledgerMissing,
          money(total),
        ),
      };
    }
    case "paid":
      return { text: copyPt.ledgerPaid };
    case "late": {
      const { days } = expectedOn(charge, enrollment, today);
      return {
        text: plural(days, [copyPt.ledgerDueDaysOne, copyPt.ledgerDueDaysMany]),
        detail: formatMessage(
          copyPt.ledgerTodayAmount,
          money(owedToday(charge, enrollment, today)),
        ),
      };
    }
    default:
      return { text: copyPt.ledgerUpcoming };
  }
}

export type ChargeRowProps = {
  charge: Charge;
  was: Charge | undefined;
  enrollment: LedgerEnrollment | undefined;
  wasEnrollment: LedgerEnrollment | undefined;
  /** Leaves the list with what the panel proposes. */
  gone: boolean;
  proposing: boolean;
  place: Place | undefined;
  today: string;
  current: boolean;
  chosen: boolean;
};

/** Redraws only when something of its own changes, whatever is being typed beside it. */
export const ChargeRow = memo(function ChargeRow({
  charge,
  was,
  enrollment,
  wasEnrollment,
  gone,
  proposing,
  place,
  today,
  current,
  chosen,
}: ChargeRowProps): ReactElement {
  const { open, toggle } = useActions();
  const row = useInSight(current);
  const { text, detail } = situation(charge, enrollment, today);
  const fresh = !was && proposing;
  const moved = (key: "due" | "cents" | "receipts"): boolean =>
    !gone && (fresh || (was !== undefined && !sameFacts(was[key], charge[key])));
  const wasText = was ? situation(was, wasEnrollment, today).text : "";
  const idle = fresh || gone;
  const show = (): void => {
    if (!idle) open({ kind: "charge", id: charge.id });
  };
  const discount = (charge.own.discount ?? 0) + creditOf(charge);
  const last = charge.receipts.at(-1);
  return (
    <TableRow
      className={styles.row}
      data-gone={gone || undefined}
      data-pencil={fresh || undefined}
      data-status={chargeStatus(charge, enrollment, today)}
      ref={row}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button,[role=checkbox]"))
          return;
        show();
      }}
      selected={current || chosen}
    >
      <TableCell>
        <Checkbox
          aria-label={formatMessage(copyPt.ledgerSelect, chargeLabel(charge))}
          checked={chosen}
          disabled={idle}
          onCheckedChange={() => toggle([charge.id], !chosen)}
        />
      </TableCell>
      <TableCell>
        <button className={styles.name} disabled={idle} onClick={show} type="button">
          {nameOf(charge)}
          {place ? <small>{formatMessage(copyPt.formatOf3, place.at, place.of)}</small> : null}
        </button>
      </TableCell>
      <TableCell>
        <Ink pencil={moved("due")}>{date(charge.due)}</Ink>
      </TableCell>
      <TableCell className="text-right">
        <Ink pencil={moved("cents")}>{money(charge.cents)}</Ink>
        {discount > 0 ? (
          <small className={styles.under}>
            {formatMessage(copyPt.ledgerLess, money(discount))}
          </small>
        ) : null}
      </TableCell>
      <TableCell>
        {last ? (
          <Ink pencil={moved("receipts")}>
            {money(receivedOf(charge))}{" "}
            <small>{formatMessage(copyPt.ledgerOn, date(last.on))}</small>
          </Ink>
        ) : null}
      </TableCell>
      <TableCell>
        <Ink pencil={!gone && (fresh || (was !== undefined && wasText !== text))}>
          <span className={styles.status}>{gone ? copyPt.ledgerLeaves : text}</span>
          {detail && !gone ? <small> {detail}</small> : null}
        </Ink>
      </TableCell>
    </TableRow>
  );
}, sameFacts);

export type GroupRowProps = {
  enrollment: LedgerEnrollment | null;
  was: LedgerEnrollment | undefined;
  rows: readonly Charge[];
  folded: boolean;
  current: boolean;
  picked: readonly string[];
  today: string;
  onFold: () => void;
};
export function GroupRow({
  enrollment,
  was,
  rows,
  folded,
  current,
  picked,
  today,
  onFold,
}: GroupRowProps): ReactElement {
  const { open, toggle } = useActions();
  const row = useInSight(current);
  const ids = rows.map(({ id }) => id);
  const all = ids.length > 0 && ids.every((id) => picked.includes(id));
  const name = enrollment ? enrollmentTitle(enrollment) : copyPt.ledgerNoEnrollment;
  const tuition = rows.filter(({ kind, canceled }) => kind === "TUITION" && !canceled);
  const paid = tuition.filter((row) => isPaid(row)).length;
  return (
    <TableRow className={styles.group} interactive={false} ref={row} selected={current}>
      <TableCell>
        <Checkbox
          aria-label={formatMessage(copyPt.ledgerSelectAll, name)}
          checked={all}
          disabled={ids.length === 0}
          indeterminate={!all && ids.some((id) => picked.includes(id))}
          onCheckedChange={() => toggle(ids, !all)}
        />
      </TableCell>
      <TableCell colSpan={COLUMNS - 1}>
        <div>
          <button
            aria-expanded={!folded}
            aria-label={formatMessage(folded ? copyPt.ledgerUnfold : copyPt.ledgerFold, name)}
            className={styles.fold}
            onClick={onFold}
            type="button"
          >
            <ChevronRight aria-hidden="true" />
          </button>
          {enrollment ? (
            <button
              className={styles.contract}
              onClick={() => open({ kind: "enrollment", id: enrollment.id })}
              type="button"
            >
              <strong>{name}</strong>
              <GroupFacts {...{ enrollment, was, today }} />
            </button>
          ) : (
            <strong>{name}</strong>
          )}
          {enrollment?.endedOn ? <Badge variant="neutral">{copyPt.ledgerEnded}</Badge> : null}
          {(enrollment ? pendingParts(enrollment) : []).map((text) => (
            <Badge key={text} variant="warning">
              {text}
            </Badge>
          ))}
          {enrollment?.risk ? <Badge variant="warning">{copyPt.ledgerRisk}</Badge> : null}
          <span className={styles.tally}>
            {enrollment && tuition.length > 0
              ? formatMessage(copyPt.ledgerPaidOf, paid, tuition.length)
              : plural(rows.length, [copyPt.ledgerChargeOne, copyPt.ledgerChargeMany])}
          </span>
        </div>
      </TableCell>
    </TableRow>
  );
}

function GroupFacts({
  enrollment,
  was,
  today,
}: Pick<GroupRowProps, "was" | "today"> & { enrollment: LedgerEnrollment }): ReactElement {
  const stay = classNow(enrollment, today);
  const next = enrollment.classes.find(({ id, from }) => from > today && id !== stay?.id);
  const period = !was || was.start !== enrollment.start || was.end !== enrollment.end;
  return (
    <>
      {stay ? (
        <Ink pencil={!was || classNow(was, today)?.classId !== stay.classId}>{stay.name}</Ink>
      ) : null}
      {next ? (
        <Ink pencil={!was?.classes.some(({ id }) => id === next.id)}>
          {formatMessage(copyPt.ledgerThen, next.name.split(" · ")[0])}
        </Ink>
      ) : null}
      <Ink pencil={period}>
        {formatMessage(copyPt.ledgerFromTo, date(enrollment.start), date(enrollment.end))}
      </Ink>
    </>
  );
}

const WIDTHS = [null, "w-36", "w-20", "w-16", "w-32", "w-24"] as const;
export function WaitingRows(): ReactElement[] {
  return Array.from({ length: WAITING_ROWS }, (_, index) => (
    <TableRow interactive={false} key={index}>
      {WIDTHS.map((width) => (
        <TableCell className={width === "w-16" ? "text-right" : undefined} key={width ?? "pick"}>
          {width ? <InlineSkeleton className={width} /> : null}
        </TableCell>
      ))}
    </TableRow>
  ));
}
