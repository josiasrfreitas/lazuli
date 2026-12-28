"use client";
import { Fragment, useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  creditOf,
  expectedOn,
  isCoveredByCredit,
  isOverdue,
  isPaid,
  ledgerSummary,
  receivedOf,
  givenBack,
  takesMoney,
  hasLaterFacts,
  withoutLastReceipt,
  type Charge,
} from "@lazuli/domain/student-ledger";
import { forgetTyped, typedDraft } from "~/lib/typed-drafts";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice } from "./inputs";
import { Line, Notice, Panel } from "./panel";
import { EditPanel } from "./panel-edit";
import { HeldReceiptPanel } from "./panel-held";
import { receiptKey } from "./kept";
import { owedAfter, refundOf, refundText } from "./refund";
import { PaymentReversalDialog } from "../profile/payment-reversal-dialog";
import { ReceiptDialog } from "../profile/receipt-dialog";
import { Negotiate } from "./finance-more";
import { ReceivePanel } from "./panel-receive";
import { ReceiptProofs } from "./receipt-proofs";
import { useLedger, useStore } from "./store";
import { chargeLabel, feesWords, nameOf } from "./texts";
import styles from "./panel.module.css";

export function ChargePanel({ charge }: { charge: Charge }): ReactElement {
  const { open, target, today } = useStore();
  const ledger = useLedger();
  const [tab, setTab] = useState<"receive" | "edit">(
    charge.canceled || (target.kind === "charge" && target.tab) ? "edit" : "receive",
  );
  const [step, setStep] = useState<"view" | "more" | "fix" | "withdraw" | "refund">("view");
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
  if (paid && step === "view" && !resuming)
    return (
      <PaidView
        charge={charge}
        onFix={() => setStep("fix")}
        onMore={() => setStep("more")}
        onWithdraw={(refund) => setStep(refund ? "refund" : "withdraw")}
        tabs={tabs}
      />
    );
  const done = (): void => {
    setStep("view");
    open({ kind: "charge", id: charge.id });
  };
  if (
    paid &&
    (step === "withdraw" || step === "refund" || (step === "fix" && hasLaterFacts(account)))
  )
    return (
      <HeldReceiptPanel
        charge={charge}
        key={step}
        onDone={done}
        tabs={tabs}
        deed={step === "refund" ? "refund" : step === "withdraw" ? "withdraw" : "fix"}
      />
    );
  return (
    <ReceivePanel charge={charge} editing={step === "fix"} key={step} onDone={done} tabs={tabs} />
  );
}

function PaidView({
  charge,
  tabs,
  onFix,
  onMore,
  onWithdraw,
}: {
  charge: Charge;
  tabs: ReactElement;
  onFix: () => void;
  onMore: () => void;
  /** Taking it back changes what came after it, so the result is shown first. */
  onWithdraw: (refund: boolean) => void;
}): ReactElement {
  const { open, today } = useStore();
  const ledger = useLedger();
  const account = accountOf(ledger, charge);
  const partial = chargeStatus(account, today) === "partial";
  const owed = expectedOn(account, today);
  const several = charge.receipts.length > 1;
  const last = charge.receipts.at(-1);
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
              variant="secondary"
            >
              {formatMessage(copyPt.ledgerGoTo, date(next.due))}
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
      <PaidAccount charge={charge} />
      {partial && owed.lateFee + owed.interest > 0 ? (
        <p className={styles.quiet}>
          {formatMessage(
            copyPt.ledgerRestWithInterest,
            money(owed.base),
            money(owed.lateFee + owed.interest),
            feesWords(owed),
          )}
        </p>
      ) : null}
      {charge.receipts.length === 0 ? null : (
        <div className={styles.pair}>
          <Button onClick={onFix} size="sm" type="button" variant="link">
            {several ? copyPt.ledgerFixLastReceipt : copyPt.ledgerFixReceipt}
          </Button>
          <ReceiptDetails charge={charge} />
        </div>
      )}
      {last && last.cents > 0 ? <TakeBack charge={charge} onHeld={onWithdraw} /> : null}
    </Panel>
  );
}

/** Who paid and who recorded it, which few look for. */
function ReceiptDetails({ charge }: { charge: Charge }): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Button onClick={() => setOpened(true)} size="sm" type="button" variant="link">
        {copyPt.ledgerReceiptDetails}
      </Button>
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

/** The two ways money leaves the charge, each with what it would owe then. */
function TakeBack({
  charge,
  onHeld,
}: {
  charge: Charge;
  onHeld: (refund: boolean) => void;
}): ReactElement {
  const { save, saving, today } = useStore();
  const ledger = useLedger();
  const several = charge.receipts.length > 1;
  const [reversing, setReversing] = useState<"REFUND" | "CANCELLATION" | null>(null);
  const payment = ledger.details.payments[charge.receipts.at(-1)?.id ?? ""];
  // Money that already went back did come in, so only the rest of the receipt can be a mistake.
  const { refunds } = accountOf(ledger, charge).history;
  const hadPart = refunds.some(({ sourceId }) => sourceId === charge.receipts.at(-1)?.id);
  // What came later was worked out over this receipt, so it goes back first.
  const held = hasLaterFacts(accountOf(ledger, charge));
  const without = withoutLastReceipt(ledger, charge.id);
  const returned = givenBack(ledger, charge.id, { on: today });
  const deeds = [
    {
      deed: "withdraw",
      label: copyPt.ledgerWrongReceipt,
      after: without,
      onSave: () =>
        save(without, formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge).toLowerCase())),
    },
    {
      deed: "refund",
      label: copyPt.reversal,
      after: returned,
      onSave: () =>
        save(returned, refundText(charge), undefined, { refunds: refundOf(charge, today) }),
    },
  ] as const;
  return (
    <div>
      <p className={styles.quiet}>{several ? copyPt.ledgerWithdrawLast : copyPt.ledgerWithdraw}</p>
      {deeds.map(({ deed, label, after, onSave }) => (
        <div className="mt-2" key={deed}>
          <div className={styles.pair}>
            <Button
              disabled={saving}
              onClick={() => {
                if (deed === "withdraw" && hadPart) setReversing("CANCELLATION");
                else if (held) onHeld(deed === "refund");
                else onSave();
              }}
              size="sm"
              type="button"
              variant="destructive-ghost"
            >
              {label}
            </Button>
          </div>
          {held || (deed === "withdraw" && hadPart) ? null : (
            <p className={styles.quiet}>
              {owedAfter(charge, { before: ledger, after, deed, today })}
            </p>
          )}
        </div>
      ))}
      {payment ? (
        <div className={`mt-2 ${styles.pair}`}>
          <Button
            disabled={saving}
            onClick={() => setReversing("REFUND")}
            size="sm"
            type="button"
            variant="destructive-ghost"
          >
            {copyPt.refundPart}
          </Button>
        </div>
      ) : null}
      {reversing && payment ? (
        <PaymentReversalDialog
          onClose={() => setReversing(null)}
          part={{ paymentEntryId: payment.id, kind: reversing }}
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

function PaidAccount({ charge }: { charge: Charge }): ReactElement {
  const ledger = useLedger();
  const { methods, details } = ledger;
  const { settled } = charge;
  const { refunds } = accountOf(ledger, charge).history;
  const partsOf = (id: string): typeof refunds => refunds.filter(({ sourceId }) => sourceId === id);
  const facts: [string, number][] = [
    [copyPt.ledgerCredit, creditOf(charge)],
    [copyPt.ledgerPunctualityTerm, settled?.punctual ?? 0],
    [copyPt.payLateFee, settled?.lateFee ?? 0],
    [copyPt.interestCharges, settled?.interest ?? 0],
    [copyPt.ledgerForgiven, settled?.forgiven ?? 0],
    [copyPt.ledgerExcess, settled?.excess ?? 0],
  ];
  return (
    <div className={styles.account}>
      <Line label={copyPt.agreed}>{money(charge.cents)}</Line>
      {facts
        .filter(([, cents]) => cents > 0)
        .map(([label, cents]) => (
          <Line key={label} label={label}>
            {money(cents)}
          </Line>
        ))}
      {charge.receipts.map(({ id, on, method, cents }) => (
        <Fragment key={id}>
          <Line
            label={`${date(on)}, ${
              methods.find(({ code }) => code === method)?.name ??
              method ??
              copyPt.ledgerMethodMissing
            }`}
          >
            {cents === 0
              ? copyPt.ledgerAllGivenBack
              : money(partsOf(id).reduce((sum, { amountCents }) => sum + amountCents, cents))}
          </Line>
          {cents > 0 &&
            partsOf(id).map((back, index) => (
              <Line
                key={`${back.date}-${index}`}
                label={formatMessage(copyPt.ledgerGivenBackOn, date(back.date))}
              >
                {`− ${money(back.amountCents)}`}
              </Line>
            ))}
          {details.payments[id] ? <ReceiptProofs payment={details.payments[id]} /> : null}
        </Fragment>
      ))}
      <Line label={copyPt.received} strong>
        {money(receivedOf(charge))}
      </Line>
    </div>
  );
}
