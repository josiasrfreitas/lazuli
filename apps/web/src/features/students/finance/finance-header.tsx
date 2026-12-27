"use client";
import type { ReactElement, ReactNode } from "react";
import { Button, InlineSkeleton, useArrival } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import { ledgerSummary, yearOf, type LedgerSummary } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useWarmTerms } from "./school-terms";
import { preloadSheet } from "./sheet-frame";
import { useStore } from "./store";
import { useWarmRenewal } from "./warm-renewal";
import styles from "./student-finance.module.css";

/** What is owed, what comes next and what came in; it follows the change being typed. */
export function FinanceHeader(): ReactElement {
  const { ledger, proposal, open, openSheet, draft, today } = useStore();
  const warmTerms = useWarmTerms();
  const warmRenewal = useWarmRenewal();
  const facts = ledger ? ledgerSummary(proposal ?? ledger, today) : null;
  const oldest = ledger ? ledgerSummary(ledger, today).oldest : null;
  const last = ledger?.enrollments.at(-1);
  return (
    <header className={styles.header}>
      <dl>
        <Figure
          label={
            facts && facts.lateCount > 0
              ? formatMessage(copyPt.ledgerOverdueIn, facts.lateCount)
              : copyPt.overdue3
          }
          late={facts !== null && facts.late > 0}
        >
          {facts && money(facts.late)}
        </Figure>
        <Figure
          label={
            facts?.next ? formatMessage(copyPt.ledgerNextOn, date(facts.next.due)) : copyPt.next
          }
        >
          {facts && headingOfNext(facts)}
        </Figure>
        <Figure label={formatMessage(copyPt.ledgerReceivedIn, yearOf(today))}>
          {facts && money(facts.received)}
        </Figure>
      </dl>
      <div className={styles.actions}>
        {draft ? (
          <Button onClick={() => openSheet(draft.target)} size="sm" variant="ghost">
            {copyPt.ledgerResumeDraft}
          </Button>
        ) : null}
        <Button
          disabled={!ledger}
          onClick={() => openSheet({ mode: "new", enrollmentId: null })}
          onFocus={warmTerms}
          onPointerEnter={() => {
            preloadSheet();
            warmTerms();
          }}
          size="sm"
          variant="secondary"
        >
          {copyPt.ledgerNewEnrollment}
        </Button>
        {last ? (
          <Button
            onClick={() => openSheet({ mode: "renew", enrollmentId: last.id })}
            onFocus={warmRenewal}
            onPointerEnter={warmRenewal}
            size="sm"
            variant="secondary"
          >
            {copyPt.ledgerRenewEnrollment}
          </Button>
        ) : null}
        {oldest ? (
          <Button onClick={() => open({ kind: "charge", id: oldest.id })} size="sm">
            {copyPt.ledgerRegisterReceipt}
          </Button>
        ) : null}
      </div>
    </header>
  );
}

function headingOfNext({ next, nextCents, allAhead }: LedgerSummary): string {
  if (next) return money(nextCents);
  return allAhead ? copyPt.ledgerAllAhead : copyPt.none2;
}

function Figure({
  label,
  late = false,
  children,
}: {
  label: string;
  late?: boolean;
  children: ReactNode;
}): ReactElement {
  const arrival = useArrival(Boolean(children));
  return (
    <div data-late={late || undefined}>
      <dt>{label}</dt>
      <dd className={arrival}>{children || <InlineSkeleton className="w-16" shape="block" />}</dd>
    </div>
  );
}
