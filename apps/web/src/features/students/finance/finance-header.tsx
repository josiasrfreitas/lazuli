"use client";
import type { ReactElement, ReactNode } from "react";
import { Button, InlineSkeleton, useArrival } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { ledgerSummary, yearOf, type LedgerSummary } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { FinanceMore } from "./finance-more";
import { ReceiveRoom } from "./header-place";
import { useWarmTerms } from "./school-terms";
import { forgetSheet } from "./sheet-draft";
import { nextSheet } from "./sheet-start";
import { useStore } from "./store";
import { useWarmRenewal } from "./warm-renewal";
import styles from "./student-finance.module.css";

const lateLabel = (facts: LedgerSummary | null): string =>
  facts && facts.lateCount > 0
    ? formatMessage(copyPt.ledgerOverdueIn, facts.lateCount)
    : copyPt.overdue3;
const nextLabel = (facts: LedgerSummary | null): string =>
  facts?.next ? formatMessage(copyPt.ledgerNextOn, date(facts.next.due)) : copyPt.next;

/** The sheet somebody left half filled, to go on with or to drop. */
function LeftOpen(): ReactElement | null {
  const { ledger, openSheet, draft, readDraft } = useStore();
  if (!draft) return null;
  return (
    <>
      <Button
        onClick={() => {
          if (ledger) forgetSheet(ledger.studentId, draft.target);
          readDraft();
        }}
        size="sm"
        variant="ghost"
      >
        {copyPt.ledgerDropDraft}
      </Button>
      <Button onClick={() => openSheet(draft.target)} size="sm" variant="ghost">
        {copyPt.ledgerResumeDraft}
      </Button>
    </>
  );
}

/** What is owed, what comes next and what came in; it follows the change being typed. */
export function FinanceHeader(): ReactElement {
  const { ledger, proposal, today } = useStore();
  const facts = ledger ? ledgerSummary(proposal ?? ledger, today) : null;
  return (
    <header className={styles.header}>
      <dl>
        <Figure label={lateLabel(facts)} late={facts !== null && facts.late > 0}>
          {facts && money(facts.late)}
        </Figure>
        <Figure label={nextLabel(facts)}>{facts && headingOfNext(facts)}</Figure>
        <Figure
          label={formatMessage(copyPt.ledgerReceivedIn, yearOf(today))}
          note={facts && formatMessage(copyPt.ledgerStillOwed, money(facts.owed))}
        >
          {facts && money(facts.received)}
        </Figure>
      </dl>
      <HeaderActions />
    </header>
  );
}

/** What is done from here: an enrollment, the oldest one to receive, and the rest in a menu. */
function HeaderActions(): ReactElement {
  const { ledger, open, openSheet, today } = useStore();
  const warmTerms = useWarmTerms();
  const warmRenewal = useWarmRenewal();
  const warm = (): void => {
    warmTerms();
    warmRenewal();
  };
  const oldest = ledger ? ledgerSummary(ledger, today).oldest : null;
  return (
    <div className={styles.actions}>
      <LeftOpen />
      <Button
        disabled={!ledger}
        onClick={() => ledger && openSheet(nextSheet(ledger))}
        onFocus={warm}
        onPointerEnter={warm}
        size="sm"
        variant="secondary"
      >
        {copyPt.ledgerNewEnrollment}
      </Button>
      {ledger ? null : <ReceiveRoom />}
      {oldest ? (
        <Button onClick={() => open({ kind: "charge", id: oldest.id })} size="sm">
          {copyPt.receive}
        </Button>
      ) : null}
      <FinanceMore />
    </div>
  );
}

function headingOfNext({ next, nextCents, allAhead, late }: LedgerSummary): string {
  if (next) return money(nextCents);
  // Nothing to come with something overdue is not everything paid.
  return allAhead && late === 0 ? copyPt.ledgerAllAhead : copyPt.none2;
}

function Figure({
  label,
  note,
  late = false,
  children,
}: {
  label: string;
  note?: string | null;
  late?: boolean;
  children: ReactNode;
}): ReactElement {
  const arrival = useArrival(Boolean(children));
  return (
    <div data-late={late || undefined}>
      <dt>{label}</dt>
      <dd className={arrival}>
        {children || <InlineSkeleton className="w-16" shape="block" />}
        {note ? <small>{note}</small> : null}
      </dd>
    </div>
  );
}
