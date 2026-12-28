"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  expectedOn,
  isCoveredByCredit,
  isOverdue,
  isPaid,
  ledgerSummary,
  takesMoney,
  hasLaterFacts,
  lastHeld,
  withoutLastReceipt,
  type Charge,
} from "@lazuli/domain/student-ledger";
import { forgetTyped, typedDraft } from "~/lib/typed-drafts";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice } from "./inputs";
import { ChargeStatement, type UndoRefund } from "./charge-statement";
import { Notice, Panel } from "./panel";
import { EditPanel } from "./panel-edit";
import { HeldReceiptPanel } from "./panel-held";
import { editKey, receiptKey } from "./kept";
import { RefundPanel, useRefundKept } from "./panel-refund";
import { RefundPartPanel, UndoRefundPanel } from "./panel-refund-part";
import { ReasonField, withReason } from "./reason";
import { owedAfter } from "./refund";
import { PaymentReversalDialog } from "../profile/payment-reversal-dialog";
import { ReceiptDialog } from "../profile/receipt-dialog";
import { Negotiate } from "./finance-more";
import { ReceivePanel } from "./panel-receive";
import { useLedger, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

export function ChargePanel({ charge }: { charge: Charge }): ReactElement {
  const { open, target, today } = useStore();
  const ledger = useLedger();
  const [tab, setTab] = useState<"receive" | "edit">(
    charge.canceled ||
      (target.kind === "charge" && target.tab) ||
      // A change left half typed is where the person was.
      typedDraft(ledger.studentId, editKey(charge.id))
      ? "edit"
      : "receive",
  );
  const [step, setStep] = useState<"view" | "more" | "fix" | "withdraw" | "refund" | "part">(() =>
    typedDraft(ledger.studentId, `refund-part:${charge.id}`) ? "part" : "view",
  );
  const [undoing, setUndoing] = useState<Parameters<UndoRefund>[0] | null>(null);
  const returning = useRefundKept(charge);
  const { reason } = returning.value;
  const account = accountOf(ledger, charge);
  const paid = isPaid(charge) || isCoveredByCredit(account);
  // What was typed for it goes on being typed, also when somebody else received a part meanwhile.
  const typed = typedDraft(ledger.studentId, receiptKey(charge.id)) !== null;
  const resuming = step === "view" && typed && takesMoney(account);

  const choice = (
    <Choice
      hidden
      label={copyPt.ledgerWhatToDo}
      onChange={(next) => {
        setTab(next);
        setStep("view");
        setUndoing(null);
      }}
      options={[
        { id: "receive", label: paid ? copyPt.payment : copyPt.receive },
        { id: "edit", label: copyPt.ledgerChangeCharge },
      ]}
      value={tab}
    />
  );
  const tabs = isOverdue(account, today) ? (
    <>
      {choice}
      <Negotiate chargeIds={[charge.id]} />
    </>
  ) : (
    choice
  );
  if (tab === "edit") return <EditPanel charge={charge} tabs={tabs} />;
  const done = (): void => {
    setStep("view");
    returning.forget();
    setUndoing(null);
    open({ kind: "charge", id: charge.id });
  };
  if (undoing)
    return (
      <UndoRefundPanel
        charge={charge}
        key={undoing.id}
        onBack={() => setUndoing(null)}
        onDone={done}
        refund={undoing}
        tabs={tabs}
      />
    );
  if (step === "part" && charge.receipts.some(({ cents }) => cents > 0))
    return (
      <RefundPartPanel
        charge={charge}
        onBack={() => setStep("view")}
        onDone={done}
        reason={reason}
        tabs={tabs}
      />
    );
  if (paid && step === "view" && !resuming)
    return (
      <PaidView
        charge={charge}
        onFix={() => setStep("fix")}
        onMore={() => setStep("more")}
        onPart={() => setStep("part")}
        onUndoRefund={setUndoing}
        onReason={(next) => returning.set({ reason: next })}
        onSaved={returning.forget}
        onRefund={() => setStep("refund")}
        onWithdraw={() => setStep("withdraw")}
        reason={reason}
        tabs={tabs}
      />
    );
  if (paid && step === "refund")
    return (
      <RefundPanel
        charge={charge}
        onBack={() => setStep("view")}
        onDone={done}
        kept={returning}
        tabs={tabs}
      />
    );
  if (paid && (step === "withdraw" || (step === "fix" && hasLaterFacts(account))))
    return (
      <HeldReceiptPanel
        charge={charge}
        deed={step === "withdraw" ? "withdraw" : "fix"}
        key={step}
        onDone={done}
        reason={reason}
        tabs={tabs}
      />
    );
  return (
    <ReceivePanel
      charge={charge}
      editing={step === "fix"}
      key={step}
      onDone={done}
      onUndoRefund={setUndoing}
      tabs={tabs}
    />
  );
}

function PaidView({
  charge,
  tabs,
  onFix,
  onMore,
  onUndoRefund,
  ...takeBack
}: {
  charge: Charge;
  tabs: ReactElement;
  onFix: () => void;
  onMore: () => void;
  onUndoRefund: UndoRefund;
} & Omit<Parameters<typeof TakeBack>[0], "charge">): ReactElement {
  const { open, today } = useStore();
  const ledger = useLedger();
  const account = accountOf(ledger, charge);
  const partial = chargeStatus(account, today) === "partial";
  const owed = expectedOn(account, today);
  const last = lastHeld(charge);
  const next = ledgerSummary(
    { ...ledger, charges: ledger.charges.filter(({ id }) => id !== charge.id) },
    today,
  ).oldest;
  return (
    <Panel
      aside={
        <>
          {partial ? (
            <Button onClick={onMore} size="sm" type="button">
              {copyPt.ledgerReceiveRest}
            </Button>
          ) : null}
          {next ? (
            <Button
              onClick={() => open({ kind: "charge", id: next.id })}
              size="sm"
              type="button"
              variant="link"
            >
              {formatMessage(copyPt.ledgerGoTo, nameOf(next).toLowerCase(), date(next.due))}
            </Button>
          ) : null}
        </>
      }
      note={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
      title={
        partial ? formatMessage(copyPt.formatPayMissing, money(owed.total)) : copyPt.paidFeminine
      }
    >
      {tabs}
      <TypedForNothing charge={charge} />
      <ChargeStatement
        account={account}
        onFix={onFix}
        onUndoRefund={onUndoRefund}
        today={today}
        total={partial ? copyPt.ledgerOpenToday : copyPt.remaining}
      />
      {charge.receipts.length > 0 ? <ReceiptDetails charge={charge} /> : null}
      {last ? <TakeBack charge={charge} {...takeBack} /> : null}
    </Panel>
  );
}

/** Who paid and who recorded it, which few look for. */
function ReceiptDetails({ charge }: { charge: Charge }): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button className={styles.link} onClick={() => setOpened(true)} type="button">
        {copyPt.ledgerReceiptDetails}
      </button>
      {opened ? (
        <ReceiptDialog
          installmentId={charge.id}
          onClose={() => setOpened(false)}
          open
          subject={formatMessage(copyPt.ledgerAmountDue, nameOf(charge), date(charge.due))}
        />
      ) : null}
    </>
  );
}

/** The two ways money leaves the charge. A mistake never happened, so it goes at once. */
function TakeBack({
  charge,
  reason,
  onReason,
  onSaved,
  onRefund,
  onPart,
  onWithdraw,
}: {
  charge: Charge;
  reason: string;
  onReason: (reason: string) => void;
  onSaved: () => void;
  onRefund: () => void;
  onPart: () => void;
  /** Taking it back changes what came after it, so the result is shown first. */
  onWithdraw: () => void;
}): ReactElement {
  const { save, saving, today } = useStore();
  const ledger = useLedger();
  const [asked, setAsked] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const last = lastHeld(charge);
  const payment = ledger.details.payments[last?.id ?? ""];
  // Money that already went back did come in, so only the rest of the receipt can be a mistake.
  const { refunds } = accountOf(ledger, charge).history;
  const hadPart = refunds.some(({ sourceId }) => sourceId === last?.id);
  // What came later was worked out over this receipt, so it goes back first.
  const held = hasLaterFacts(accountOf(ledger, charge));
  const without = withoutLastReceipt(ledger, charge.id);
  const did = formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge).toLowerCase());
  const never = owedAfter(charge, { before: ledger, after: without, deed: "withdraw", today });
  return (
    <div>
      <div className={styles.line}>
        <span>
          {charge.receipts.length > 1 ? copyPt.ledgerWithdrawLast : copyPt.ledgerWithdraw}
        </span>
        {asked || reason ? null : (
          <button className={styles.link} onClick={() => setAsked(true)} type="button">
            {copyPt.ledgerGiveReason}
          </button>
        )}
      </div>
      {asked || reason ? (
        <ReasonField
          autoFocus={asked}
          label={copyPt.undoTerminationReason}
          onChange={onReason}
          optional
          value={reason}
        />
      ) : null}
      <div className="mt-1">
        <div className={styles.pair}>
          <Button
            disabled={saving}
            onClick={onRefund}
            size="sm"
            type="button"
            variant="destructive-ghost"
          >
            {copyPt.reversal}
          </Button>
          <Button
            disabled={saving}
            onClick={onPart}
            size="sm"
            type="button"
            variant="destructive-ghost"
          >
            {copyPt.refundPart}
          </Button>
          <Button
            disabled={saving}
            onClick={() => {
              if (hadPart && payment) setCanceling(true);
              else if (held) onWithdraw();
              else save(without, withReason(did, reason), undefined, { saved: onSaved });
            }}
            size="sm"
            type="button"
            variant="destructive-ghost"
          >
            {copyPt.ledgerWrongReceipt}
          </Button>
        </div>
        {held || hadPart || !never ? null : (
          <p className={styles.quiet}>{formatMessage(copyPt.ledgerIfWrong, never)}</p>
        )}
      </div>
      {canceling && payment ? (
        <PaymentReversalDialog
          onClose={() => setCanceling(false)}
          part={{ paymentEntryId: payment.id, kind: "CANCELLATION" }}
          studentId={ledger.studentId}
        />
      ) : null}
    </div>
  );
}

/** Someone else received all of it while an amount was being typed here. */
function TypedForNothing({ charge }: { charge: Charge }): ReactElement | null {
  const { studentId } = useLedger();
  const [gone, setGone] = useState(false);
  const key = receiptKey(charge.id);
  const amount = typedDraft(studentId, key)?.value["amount"];
  if (gone || typeof amount !== "number") return null;
  return (
    <Notice>
      {formatMessage(copyPt.ledgerTypedAlreadyPaid, money(amount))}{" "}
      <button
        className={styles.link}
        onClick={() => {
          forgetTyped(studentId, key);
          setGone(true);
        }}
        type="button"
      >
        {copyPt.discard}
      </button>
    </Notice>
  );
}
