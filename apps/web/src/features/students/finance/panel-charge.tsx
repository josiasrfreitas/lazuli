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
  withoutImported,
  withoutLastReceipt,
  type Account,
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
import { RefundPanel, useRefundKept, type RefundKept } from "./panel-refund";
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

type Step = "view" | "more" | "fix" | "withdraw" | "refund" | "part";
type Undone = Parameters<UndoRefund>[0];
type Way = { step: Step; undoing: Undone | null };

function useOpensInEdit(charge: Charge): boolean {
  const { target } = useStore();
  const { studentId } = useLedger();
  return Boolean(
    charge.canceled ||
    (target.kind === "charge" && target.tab) ||
    // A change left half typed is where the person was.
    typedDraft(studentId, editKey(charge.id)),
  );
}

export function ChargePanel({ charge }: { charge: Charge }): ReactElement {
  const { open, today } = useStore();
  const ledger = useLedger();
  const opensInEdit = useOpensInEdit(charge);
  const [tab, setTab] = useState<"receive" | "edit">(opensInEdit ? "edit" : "receive");
  const [way, setWay] = useState<Way>(() => ({
    step: typedDraft(ledger.studentId, `refund-part:${charge.id}`) ? "part" : "view",
    undoing: null,
  }));
  const returning = useRefundKept(charge);
  const account = accountOf(ledger, charge);
  const paid = isPaid(charge) || isCoveredByCredit(account);

  const choice = (
    <Choice
      hidden
      label={copyPt.ledgerWhatToDo}
      onChange={(next) => {
        setTab(next);
        setWay({ step: "view", undoing: null });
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
  return (
    <ReceiveTab
      account={account}
      onDone={() => {
        setWay({ step: "view", undoing: null });
        returning.forget();
        open({ kind: "charge", id: charge.id });
      }}
      paid={paid}
      returning={returning}
      setWay={(patch) => setWay((now) => ({ ...now, ...patch }))}
      tabs={tabs}
      way={way}
    />
  );
}

type TabProps = {
  account: Account;
  paid: boolean;
  tabs: ReactElement;
  way: Way;
  setWay: (patch: Partial<Way>) => void;
  returning: RefundKept;
  onDone: () => void;
};
/** What a paid charge shows in each step; null where money is received, or a receipt is fixed. */
function paidStep(
  { account, way: { step } }: TabProps,
  studentId: string,
): "view" | "refund" | "withdraw" | "fix" | null {
  // What was typed for it goes on being typed, also when somebody else received a part meanwhile.
  const typed = typedDraft(studentId, receiptKey(account.charge.id)) !== null;
  if (step === "view") return typed && takesMoney(account) ? null : step;
  if (step === "refund" || step === "withdraw") return step;
  return step === "fix" && hasLaterFacts(account) ? step : null;
}

function ReceiveTab(props: TabProps): ReactElement {
  const { account, paid, tabs, way, setWay, returning, onDone } = props;
  const { charge } = account;
  const { step, undoing } = way;
  const { studentId } = useLedger();
  if (undoing)
    return (
      <UndoRefundPanel
        charge={charge}
        key={undoing.id}
        onBack={() => setWay({ undoing: null })}
        onDone={onDone}
        refund={undoing}
        tabs={tabs}
      />
    );
  if (step === "part" && charge.receipts.some(({ cents }) => cents > 0))
    return (
      <RefundPartPanel
        charge={charge}
        onBack={() => setWay({ step: "view" })}
        onDone={onDone}
        reason={returning.value.reason}
        tabs={tabs}
      />
    );
  const shown = paid ? paidStep(props, studentId) : null;
  if (shown) return <PaidTab {...props} step={shown} />;
  return (
    <ReceivePanel
      charge={charge}
      editing={step === "fix"}
      key={step}
      onDone={onDone}
      onUndoRefund={(refund) => setWay({ undoing: refund })}
      tabs={tabs}
    />
  );
}

function PaidTab({
  account: { charge },
  step,
  tabs,
  setWay,
  returning,
  onDone,
}: TabProps & { step: NonNullable<ReturnType<typeof paidStep>> }): ReactElement {
  const { reason } = returning.value;
  if (step === "view")
    return (
      <PaidView
        charge={charge}
        onFix={() => setWay({ step: "fix" })}
        onMore={() => setWay({ step: "more" })}
        onPart={() => setWay({ step: "part" })}
        onUndoRefund={(refund) => setWay({ undoing: refund })}
        onReason={(next) => returning.set({ reason: next })}
        onSaved={returning.forget}
        onRefund={() => setWay({ step: "refund" })}
        onWithdraw={() => setWay({ step: "withdraw" })}
        reason={reason}
        tabs={tabs}
      />
    );
  if (step === "refund")
    return (
      <RefundPanel
        charge={charge}
        onBack={() => setWay({ step: "view" })}
        onDone={onDone}
        kept={returning}
        tabs={tabs}
      />
    );
  return (
    <HeldReceiptPanel
      charge={charge}
      deed={step}
      key={step}
      onDone={onDone}
      reason={reason}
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

type TakeBackProps = {
  charge: Charge;
  reason: string;
  onReason: (reason: string) => void;
  onSaved: () => void;
  onRefund: () => void;
  onPart: () => void;
  /** Taking it back changes what came after it, so the result is shown first. */
  onWithdraw: () => void;
};
/** The two ways money leaves the charge. A mistake never happened, so it goes at once. */
function TakeBack({ onReason, ...props }: TakeBackProps): ReactElement {
  const { charge, reason } = props;
  const [asked, setAsked] = useState(false);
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
      <WaysBack {...props} />
    </div>
  );
}

function WaysBack({
  charge,
  reason,
  onSaved,
  onRefund,
  onPart,
  onWithdraw,
}: Omit<TakeBackProps, "onReason">): ReactElement {
  const { save, today } = useStore();
  const ledger = useLedger();
  const [canceling, setCanceling] = useState(false);
  const last = lastHeld(charge);
  const payment = ledger.details.payments[last?.id ?? ""];
  // Money that already went back did come in, so only the rest of the receipt can be a mistake.
  const { refunds } = accountOf(ledger, charge).history;
  const hadPart = refunds.some(({ sourceId }) => sourceId === last?.id);
  // What came later was worked out over this receipt, so it goes back first.
  const held = hasLaterFacts(accountOf(ledger, charge));
  const without = withoutImported(withoutLastReceipt(ledger, charge.id), ledger);
  const did = formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge).toLowerCase());
  const never = owedAfter(charge, { before: ledger, after: without, deed: "withdraw", today });
  const withdraw = (): void => {
    if (hadPart && payment) setCanceling(true);
    else if (held) onWithdraw();
    else save(without, { text: withReason(did, reason), extras: { saved: onSaved } });
  };
  return (
    <>
      <div className="mt-1">
        <div className={styles.pair}>
          <WayBack label={copyPt.reversal} onPress={onRefund} />
          <WayBack label={copyPt.refundPart} onPress={onPart} />
          <WayBack label={copyPt.ledgerWrongReceipt} onPress={withdraw} />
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
    </>
  );
}

function WayBack({ label, onPress }: { label: string; onPress: () => void }): ReactElement {
  const { saving } = useStore();
  return (
    <Button disabled={saving} onClick={onPress} size="sm" type="button" variant="destructive-ghost">
      {label}
    </Button>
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
