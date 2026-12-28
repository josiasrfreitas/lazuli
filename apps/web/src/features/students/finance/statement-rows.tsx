"use client";
import { memo, useEffect, useRef, type ReactElement, type ReactNode, type RefObject } from "react";
import { Badge, Checkbox, InlineSkeleton, TableCell, TableRow } from "@lazuli/ui";
import { ChevronRight } from "lucide-react";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  baseOf,
  chargeStatus,
  classNow,
  expectedOn,
  owedToday,
  creditOf,
  receivedOf,
  sameFacts,
  termOf,
  type Account,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type Place,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useActions } from "./store";
import { chargeLabel, enrollmentTitle, feesWords, nameOf, pendingParts, plural } from "./texts";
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

/** The element that scrolls the list where the panel lies over its end. */
function scrollerOf(element: Element): Element {
  let up = element.parentElement;
  while (up && !(up.scrollHeight > up.clientHeight + 1 && /auto|scroll/u.test(overflowOf(up))))
    up = up.parentElement;
  return up ?? document.documentElement;
}
const overflowOf = (element: Element): string => globalThis.getComputedStyle(element).overflowY;

/** Under the panel, the line and a whole one above it stay in sight, and none is cut at the top. */
function showOverPanel(row: HTMLElement, behavior: ScrollBehavior): void {
  const above = row.previousElementSibling ?? row;
  const panel = row.closest("section")?.nextElementSibling;
  const room = scrollerOf(row).getBoundingClientRect();
  const covered = panel?.getBoundingClientRect().height ?? 0;
  const seen =
    above.getBoundingClientRect().top >= room.top &&
    row.getBoundingClientRect().bottom <= room.bottom - covered;
  if (!seen) above.scrollIntoView({ block: "start", behavior });
}

/** What is open beside the list, or over its end on a phone, is never out of sight. */
function useInSight(current: boolean): RefObject<HTMLTableRowElement | null> {
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (!current || !row.current) return;
    const matches = (query: string): boolean => globalThis.matchMedia(query).matches;
    const behavior = matches("(prefers-reduced-motion: reduce)") ? "auto" : "smooth";
    if (matches("(max-width: 64rem)")) showOverPanel(row.current, behavior);
    else row.current.scrollIntoView({ block: "nearest", behavior });
  }, [current]);
  return row;
}

function situation(account: Account, today: string): { text: string; detail?: string } {
  switch (chargeStatus(account, today)) {
    case "canceled": {
      return { text: copyPt.cancelledFeminine };
    }
    case "partial": {
      const { total, lateFee, interest } = expectedOn(account, today);
      return {
        text: copyPt.ledgerPartial,
        detail:
          lateFee + interest > 0
            ? formatMessage(
                copyPt.ledgerMissingWithInterest,
                money(total),
                feesWords({ lateFee, interest }),
              )
            : formatMessage(copyPt.formatPayTotalMissing, money(total)),
      };
    }
    case "paid": {
      // Closed without all of the money: what was let go is part of how it ended.
      const forgiven = account.charge.settled?.forgiven ?? 0;
      return forgiven > 0
        ? {
            text: copyPt.ledgerPartial,
            detail: formatMessage(copyPt.ledgerForgivenRest, money(forgiven)),
          }
        : { text: copyPt.paidFeminine };
    }
    case "late": {
      const { daysLate } = expectedOn(account, today);
      return {
        text: plural(daysLate, [copyPt.ledgerDueDaysOne, copyPt.ledgerDueDaysMany]),
        detail: formatMessage(copyPt.ledgerOwesToday, money(owedToday(account, today))),
      };
    }
    default: {
      return { text: copyPt.upcoming };
    }
  }
}

export type ChargeRowProps = {
  charge: Charge;
  was: Charge | undefined;
  account: Account;
  wasAccount: Account | undefined;
  /** Leaves the list with what the panel proposes. */
  gone: boolean;
  proposing: boolean;
  /** None for what is not saved yet: its number is given when it is. */
  place: Place | undefined;
  today: string;
  current: boolean;
  chosen: boolean;
};

type Pencils = Record<"due" | "cents" | "receipts" | "status", boolean>;
/** Which values of the line are only proposed. */
function pencilsOf(props: ChargeRowProps): Pencils {
  const { charge, was, account, wasAccount, gone, proposing, today } = props;
  if (gone || !was) {
    const fresh = !gone && proposing;
    return { due: fresh, cents: fresh, receipts: fresh, status: fresh };
  }
  const wasText = wasAccount ? situation(wasAccount, today).text : "";
  return {
    due: !sameFacts(was.due, charge.due),
    cents: !sameFacts(was.cents, charge.cents),
    receipts: !sameFacts(was.receipts, charge.receipts),
    status: wasText !== situation(account, today).text,
  };
}

/** What comes off the price, and what is left of it to pay. */
function Cuts({ account }: { account: Account }): ReactElement | null {
  const { charge, enrollment } = account;
  const cuts = [
    [copyPt.ledgerLessDiscount, termOf({ charge, enrollment }, "discount") ?? 0] as const,
    [copyPt.ledgerLessCredit, creditOf(charge)] as const,
  ].filter(([, cents]) => cents > 0);
  if (cuts.length === 0) return null;
  return (
    <>
      {cuts.map(([words, cents]) => (
        <small className={styles.under} key={words}>
          {formatMessage(words, money(cents))}
        </small>
      ))}
      <small className={styles.under}>
        {formatMessage(copyPt.ledgerLeftToPay, money(baseOf(charge, enrollment)))}
      </small>
    </>
  );
}

function PlaceOf({ place }: { place: Place | undefined }): ReactElement | null {
  if (!place || place.of <= 1) return null;
  return <small>{formatMessage(copyPt.formatOf3, place.at, place.of)}</small>;
}

function Received({ charge, pencil }: { charge: Charge; pencil: boolean }): ReactElement | null {
  const last = charge.receipts.findLast(({ cents }) => cents > 0);
  if (!last) return null;
  return (
    <Ink pencil={pencil}>
      {money(receivedOf(charge))}{" "}
      <small className={styles.whole}>{formatMessage(copyPt.formatIn2, date(last.on))}</small>
    </Ink>
  );
}

/** Redraws only when something of its own changes, whatever is being typed beside it. */
export const ChargeRow = memo(function ChargeRow(props: ChargeRowProps): ReactElement {
  const { charge, was, account, gone, proposing, place, today, current, chosen } = props;
  const { open, toggle } = useActions();
  const row = useInSight(current);
  const { text, detail } = situation(account, today);
  const fresh = !was && proposing;
  const pencils = pencilsOf(props);
  const idle = fresh || gone;
  const show = (): void => {
    if (!idle) open({ kind: "charge", id: charge.id });
  };
  return (
    <TableRow
      data-gone={gone || undefined}
      data-pencil={fresh || undefined}
      data-status={chargeStatus(account, today)}
      ref={row}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button,input,[role=checkbox]"))
          return;
        show();
      }}
      selected={current || chosen}
    >
      <TableCell>
        <Checkbox
          aria-label={formatMessage(copyPt.formatSelect, chargeLabel(charge))}
          checked={chosen}
          disabled={idle}
          onCheckedChange={() => toggle([charge.id], !chosen)}
        />
      </TableCell>
      <TableCell>
        <button className={styles.name} disabled={idle} onClick={show} type="button">
          {nameOf(charge)}
          <PlaceOf place={place} />
        </button>
      </TableCell>
      <TableCell>
        <Ink pencil={pencils.due}>{date(charge.due)}</Ink>
      </TableCell>
      <TableCell className="text-right">
        <Ink pencil={pencils.cents}>{money(charge.cents)}</Ink>
        <Cuts account={account} />
      </TableCell>
      <TableCell>
        <Received charge={charge} pencil={pencils.receipts} />
      </TableCell>
      <TableCell>
        <Ink pencil={pencils.status}>
          <span className={styles.status}>{gone ? copyPt.ledgerLeaves : text}</span>
          {detail && !gone ? <small className={styles.today}> {detail}</small> : null}
        </Ink>
      </TableCell>
    </TableRow>
  );
}, sameFacts);

/** Tuition paid in full, of all that was charged; one paid in part still counts as owed. */
export type Settled = { paid: number; of: number };
export function settledOf(
  ledger: LedgerFacts,
  { rows, today }: { rows: readonly Charge[]; today: string },
): Settled {
  const tuition = rows.filter(({ kind, canceled }) => kind === "TUITION" && !canceled);
  const paid = tuition.filter((row) => chargeStatus(accountOf(ledger, row), today) === "paid");
  return { paid: paid.length, of: tuition.length };
}

export type GroupRowProps = {
  enrollment: LedgerEnrollment | null;
  was: LedgerEnrollment | undefined;
  rows: readonly Charge[];
  settled: Settled;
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
  settled,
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
  return (
    <TableRow data-group interactive={false} ref={row} selected={current}>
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
            aria-label={formatMessage(folded ? copyPt.formatOpen : copyPt.ledgerFold, name)}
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
          {enrollment ? <Standing enrollment={enrollment} /> : null}
          <span className={styles.tally}>
            {enrollment && settled.of > 0
              ? formatMessage(copyPt.formatOfPaid, settled.paid, settled.of)
              : plural(rows.length, [copyPt.ledgerChargeOne, copyPt.formatPayCharges])}
          </span>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** Whether it ended, what it still lacks and whether the student may leave. */
function Standing({ enrollment }: { enrollment: LedgerEnrollment }): ReactElement {
  return (
    <>
      {enrollment.endedOn ? <Badge variant="neutral">{copyPt.closed}</Badge> : null}
      {pendingParts(enrollment).map((text) => (
        <Badge key={text} variant="warning">
          {text}
        </Badge>
      ))}
      {enrollment.risk ? <Badge variant="warning">{copyPt.atRisk}</Badge> : null}
    </>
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
        {formatMessage(copyPt.inicioAnswerMonths, date(enrollment.start), date(enrollment.end))}
      </Ink>
    </>
  );
}

const BARS = [
  { id: "pick", bar: null },
  { id: "name", bar: <InlineSkeleton className="w-36" /> },
  { id: "due", bar: <InlineSkeleton className="w-20" /> },
  { id: "amount", bar: <InlineSkeleton className="w-16" /> },
  { id: "received", bar: <InlineSkeleton className="w-32" /> },
  { id: "status", bar: <InlineSkeleton className="w-24" /> },
] as const;
export function WaitingRows(): ReactElement[] {
  return Array.from({ length: WAITING_ROWS }, (_row, index) => (
    <TableRow interactive={false} key={index}>
      {BARS.map(({ id, bar }) => (
        <TableCell className={id === "amount" ? "text-right" : undefined} key={id}>
          {bar}
        </TableCell>
      ))}
    </TableRow>
  ));
}
