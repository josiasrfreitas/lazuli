"use client";
import { useState, type ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  chargeStatus,
  creditOf,
  expectedOn,
  isCoveredByCredit,
  isPaid,
  ledgerSummary,
  receivedOf,
  hasLaterFacts,
  withoutLastReceipt,
  type Charge,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Choice } from "./inputs";
import { Line, Panel } from "./panel";
import { EditPanel } from "./panel-edit";
import { HeldReceiptPanel } from "./panel-held";
import { ReceivePanel } from "./panel-receive";
import { useLedger, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

export function ChargePanel({ charge }: { charge: Charge }): ReactElement {
  const { open, target } = useStore();
  const ledger = useLedger();
  const [tab, setTab] = useState<"receive" | "edit">(
    charge.canceled || (target.kind === "charge" && target.tab) ? "edit" : "receive",
  );
  const [step, setStep] = useState<"view" | "more" | "fix" | "withdraw">("view");
  const account = accountOf(ledger, charge);
  const paid = isPaid(charge) || isCoveredByCredit(account);
  const tabs = (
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
  if (tab === "edit") return <EditPanel charge={charge} tabs={tabs} />;
  if (paid && step === "view")
    return (
      <PaidView
        charge={charge}
        onFix={() => setStep("fix")}
        onMore={() => setStep("more")}
        onWithdraw={() => setStep("withdraw")}
        tabs={tabs}
      />
    );
  const done = (): void => {
    setStep("view");
    open({ kind: "charge", id: charge.id });
  };
  if (paid && (step === "withdraw" || (step === "fix" && hasLaterFacts(account))))
    return (
      <HeldReceiptPanel
        charge={charge}
        key={step}
        onDone={done}
        tabs={tabs}
        withdraw={step === "withdraw"}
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
  onWithdraw: () => void;
}): ReactElement {
  const { open, save, saving, today } = useStore();
  const ledger = useLedger();
  const account = accountOf(ledger, charge);
  const partial = chargeStatus(account, today) === "partial";
  const owed = expectedOn(account, today);
  const several = charge.receipts.length > 1;
  // What came later was worked out over this receipt, so it goes back first.
  const held = hasLaterFacts(account);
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
      <PaidAccount charge={charge} />
      {partial && owed.lateFee + owed.interest > 0 ? (
        <p className={styles.quiet}>
          {formatMessage(
            copyPt.ledgerRestWithInterest,
            money(owed.base),
            money(owed.lateFee + owed.interest),
          )}
        </p>
      ) : null}
      {charge.receipts.length === 0 ? null : (
        <div className={styles.pair}>
          <Button onClick={onFix} size="sm" type="button" variant="link">
            {several ? copyPt.ledgerFixLastReceipt : copyPt.ledgerFixReceipt}
          </Button>
          <Button
            disabled={saving}
            onClick={() =>
              held
                ? onWithdraw()
                : save(
                    withoutLastReceipt(ledger, charge.id),
                    formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge).toLowerCase()),
                  )
            }
            size="sm"
            type="button"
            variant="destructive-ghost"
          >
            {several ? copyPt.ledgerWithdrawLast : copyPt.ledgerWithdraw}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function PaidAccount({ charge }: { charge: Charge }): ReactElement {
  const { methods } = useLedger();
  const { settled } = charge;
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
        <Line
          key={id}
          label={`${date(on)}, ${
            methods.find(({ code }) => code === method)?.name ??
            method ??
            copyPt.ledgerMethodMissing
          }`}
        >
          {money(cents)}
        </Line>
      ))}
      <Line label={copyPt.received} strong>
        {money(receivedOf(charge))}
      </Line>
    </div>
  );
}
