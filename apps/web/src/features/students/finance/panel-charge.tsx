"use client";
import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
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
  feesAgreedWith,
  hasLaterFacts,
  lastHeld,
  withoutAgreedFees,
  withoutImported,
  withoutLastReceipt,
  type Account,
  type Charge,
  type StandingFees,
} from "@lazuli/domain/student-ledger";
import { forgetTyped, typedDraft } from "~/lib/typed-drafts";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { FeesStay, didUndoWords, undoneWords } from "./agree-fees";
import { Choice } from "./inputs";
import { ChargeStatement, type UndoRefund } from "./charge-statement";
import { Notice, Panel } from "./panel";
import { EditPanel } from "./panel-edit";
import { FixHeldPanel, useMistakeBox } from "./panel-held";
import { editKey, receiptKey, refundKey, refundPartKey } from "./kept";
import { useRefundBox, useRefundKept, type OpenBox, type ReturnBox } from "./panel-refund";
import { UndoRefundPanel, useRefundPartBox } from "./panel-refund-part";
import { Resumed } from "./resumed";
import { owedAfter } from "./refund";
import { PaymentReversalDialog } from "../profile/payment-reversal-dialog";
import { Negotiate } from "./finance-more";
import { ReceivePanel } from "./panel-receive";
import { useLedger, useProposal, useStore } from "./store";
import { chargeLabel, nameOf } from "./texts";
import styles from "./panel.module.css";

type Step = "view" | "more" | "fix" | OpenBox;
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

/** The box somebody was typing in, open again where it was left. */
function boxLeftOpen(studentId: string, charge: Charge): OpenBox | null {
  const typed =
    typedDraft(studentId, refundKey(charge.id)) ?? typedDraft(studentId, refundPartKey(charge.id));
  if (!typed) return null;
  return typed.value["box"] === "part" ? "part" : "refund";
}

export function ChargePanel({ charge }: { charge: Charge }): ReactElement {
  const { open, today } = useStore();
  const ledger = useLedger();
  const opensInEdit = useOpensInEdit(charge);
  const [tab, setTab] = useState<"receive" | "edit">(opensInEdit ? "edit" : "receive");
  const [way, setWay] = useState<Way>(() => ({
    step: boxLeftOpen(ledger.studentId, charge) ?? "view",
    undoing: null,
  }));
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
        open({ kind: "charge", id: charge.id });
      }}
      paid={paid}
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
  onDone: () => void;
};
const boxOf = (step: Step): OpenBox | null =>
  step === "refund" || step === "part" || step === "mistake" ? step : null;
/** What a paid charge shows in each step; null where money is received, or a receipt is fixed. */
function paidStep({ account, way: { step } }: TabProps, studentId: string): "view" | "fix" | null {
  // What was typed for it goes on being typed, also when somebody else received a part meanwhile.
  const typed = typedDraft(studentId, receiptKey(account.charge.id)) !== null;
  if (step === "view") return typed && takesMoney(account) ? null : step;
  if (boxOf(step)) return "view";
  return step === "fix" && hasLaterFacts(account) ? step : null;
}

function ReceiveTab(props: TabProps): ReactElement {
  const { account, paid, tabs, way, setWay, onDone } = props;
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
  way,
  step,
  tabs,
  setWay,
  onDone,
}: TabProps & { step: NonNullable<ReturnType<typeof paidStep>> }): ReactElement {
  if (step === "view")
    return (
      <PaidView
        charge={charge}
        onDone={onDone}
        onFix={() => setWay({ step: "fix" })}
        onMore={() => setWay({ step: "more" })}
        onReturning={(next) => setWay({ step: next ?? "view" })}
        onUndoRefund={(refund) => setWay({ undoing: refund })}
        returning={boxOf(way.step)}
        tabs={tabs}
      />
    );
  return <FixHeldPanel charge={charge} onDone={onDone} tabs={tabs} />;
}

type PaidViewProps = {
  charge: Charge;
  tabs: ReactElement;
  returning: OpenBox | null;
  onReturning: (way: OpenBox | null) => void;
  onFix: () => void;
  onMore: () => void;
  onUndoRefund: UndoRefund;
  onDone: () => void;
};
/** The box open now, and what was typed in the two that ask. */
function useReturning(
  charge: Charge,
  returning: OpenBox | null,
): {
  box: ReturnBox | null;
  typed: Parameters<typeof Resumed>[0]["kept"];
  /** The box chosen is the one open again when the person comes back. */
  choose: (way: OpenBox | null) => void;
  forget: () => void;
} {
  const { studentId } = useLedger();
  // What was typed in one box waits while the other is open, and would be lost just the same.
  const isOpen = returning === "refund" || returning === "part";
  const kept = useRefundKept(charge, isOpen);
  const refund = useRefundBox(charge, { kept, active: returning === "refund" });
  const { kept: ofPart, ...part } = useRefundPartBox(charge, {
    kept,
    active: returning === "part",
    isOpen,
  });
  const all = [kept, ofPart];
  const boxes = { refund, part, mistake: useMistakeBox(charge, returning === "mistake") };
  return {
    box: returning && boxes[returning],
    typed: {
      resumed: all.some(({ resumed }) => resumed),
      changed: all.some(({ changed }) => changed),
      restart: () => {
        for (const { restart } of all) restart();
      },
    },
    choose: (way) => {
      if (!way || way === "mistake") return;
      if (typedDraft(studentId, refundKey(charge.id))) kept.set({ box: way });
      if (typedDraft(studentId, refundPartKey(charge.id))) ofPart.set({ box: way });
    },
    forget: () => {
      for (const { forget } of all) forget();
    },
  };
}

function PaidView({ charge, tabs, returning, onDone, ...ways }: PaidViewProps): ReactElement {
  const { today, save } = useStore();
  const ledger = useLedger();
  const account = accountOf(ledger, charge);
  const partial = chargeStatus(account, today) === "partial";
  const { box, typed, choose, forget } = useReturning(charge, returning);
  useProposal(box?.next ?? null);
  const submit = (): void => {
    if (!box?.next) return;
    const { next, text, extras } = box;
    const saved = (): void => {
      forget();
      extras.saved?.();
    };
    save(next, { text, after: onDone, extras: { ...extras, saved } });
  };
  return (
    <Panel
      {...(box
        ? {
            action: copyPt.confirm,
            onSubmit: submit,
            ready: box.next !== null,
            saves: true,
            sentence: box.sentence,
            tone: "destructive" as const,
          }
        : { aside: <Onward charge={charge} onMore={ways.onMore} partial={partial} /> })}
      fit
      note={
        <>
          {formatMessage(copyPt.ledgerAmountDue, nameOf(charge, ledger), date(charge.due))}
          <Resumed kept={typed} />
        </>
      }
      onEscape={returning ? () => ways.onReturning(null) : undefined}
      title={
        partial
          ? formatMessage(copyPt.formatPayMissing, money(expectedOn(account, today).total))
          : copyPt.paidFeminine
      }
    >
      {tabs}
      <TypedForNothing charge={charge} />
      <ChargeStatement
        account={account}
        onFix={ways.onFix}
        onUndoRefund={ways.onUndoRefund}
        today={today}
        total={partial ? copyPt.ledgerOpenToday : copyPt.remaining}
      />
      {lastHeld(charge) ? (
        <TakeBack
          box={box?.fields ?? null}
          charge={charge}
          onReturning={(next) => {
            choose(next);
            ways.onReturning(next);
          }}
          returning={returning}
        />
      ) : null}
    </Panel>
  );
}

/** Where to go from a charge that needs nothing else. */
function Onward({
  charge,
  partial,
  onMore,
}: {
  charge: Charge;
  partial: boolean;
  onMore: () => void;
}): ReactElement {
  const { open, today } = useStore();
  const ledger = useLedger();
  const next = ledgerSummary(
    { ...ledger, charges: ledger.charges.filter(({ id }) => id !== charge.id) },
    today,
  ).oldest;
  return (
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
          {formatMessage(copyPt.ledgerGoTo, nameOf(next, ledger).toLowerCase(), date(next.due))}
        </Button>
      ) : null}
    </>
  );
}

type BoxProps = {
  charge: Charge;
  returning: OpenBox | null;
  box: ReactElement | null;
  onReturning: (way: OpenBox | null) => void;
};
/** Closed with the keyboard, the person is back on the button that opened the box. */
function useFocusBack(returning: OpenBox | null): RefObject<HTMLDivElement | null> {
  const buttons = useRef<HTMLDivElement>(null);
  const wasOpen = useRef<OpenBox | null>(null);
  useEffect(() => {
    if (!returning && wasOpen.current && document.activeElement === document.body)
      buttons.current?.querySelector<HTMLElement>(`[data-way=${wasOpen.current}]`)?.focus();
    wasOpen.current = returning;
  }, [returning]);
  return buttons;
}

/** The ways money leaves the charge. A mistake never happened, so it goes at once. */
function TakeBack({ box, charge, returning, onReturning }: BoxProps): ReactElement {
  const last = lastHeld(charge);
  const ledger = useLedger();
  const payment = ledger.details.payments[last?.id ?? ""];
  // Money that already went back did come in, so only the rest of the receipt can be a mistake.
  const { refunds } = accountOf(ledger, charge).history;
  const hadPart = refunds.some(({ sourceId }) => sourceId === last?.id);
  const mistake = useMistake(charge);
  const buttons = useFocusBack(returning);
  const [canceling, setCanceling] = useState(false);
  const withdraw = (): void => {
    // What came later changes with it, so the result is shown first; pressed again, it closes.
    if (returning === "mistake" || (mistake.held && !(hadPart && payment))) {
      toggle("mistake");
      return;
    }
    onReturning(null);
    if (hadPart && payment) setCanceling(true);
    else mistake.withdraw();
  };
  const toggle = (way: OpenBox): void => onReturning(returning === way ? null : way);
  return (
    <div>
      <div className={styles.line}>
        <span>
          {charge.receipts.length > 1 ? copyPt.ledgerWithdrawLast : copyPt.ledgerWithdraw}
        </span>
      </div>
      <div className={styles.ways}>
        <div className={styles.pair} ref={buttons}>
          <WayBack
            isChosen={returning === "refund"}
            way="refund"
            label={copyPt.reversal}
            onPress={() => toggle("refund")}
          />
          <WayBack
            isChosen={returning === "part"}
            way="part"
            label={copyPt.refundPart}
            onPress={() => toggle("part")}
          />
          <WayBack
            isChosen={mistake.held && !hadPart ? returning === "mistake" : undefined}
            way="mistake"
            label={copyPt.ledgerWrongReceipt}
            onPress={withdraw}
          />
        </div>
        {returning && box ? (
          <ReturnFields key={returning}>{box}</ReturnFields>
        ) : (
          <IfMistaken hadPart={hadPart} mistake={mistake} />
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

/** What "Foi lançado errado" leaves, told before anybody presses it. */
function IfMistaken({
  mistake: { held, words, fees },
  hadPart,
}: {
  mistake: Mistake;
  hadPart: boolean;
}): ReactElement | null {
  if (hadPart) return <FeesStay fees={fees} />;
  return held || !words ? null : <p className={styles.quiet}>{words}</p>;
}

const FIRST_FIELD = "input, [role=combobox]";
const AROUND = 12;
/** Only the panel moves. What does not fit stays below, never the three ways above. */
function intoRoom(ways: HTMLElement | null | undefined): void {
  const room = ways?.closest(`.${styles.body}`);
  if (!ways || !room) return;
  const [own, frame] = [ways.getBoundingClientRect(), room.getBoundingClientRect()];
  const above = own.top - AROUND - frame.top;
  const below = own.bottom + AROUND - frame.bottom;
  room.scrollTop += Math.min(above, Math.max(below, 0));
}

/** The box of the way chosen: the person goes on from its first field, or from what it says. */
function ReturnFields({ children }: { children: ReactElement }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Focus would jump there; the panel goes to the box so the eye can follow the buttons.
    const field = box.current?.querySelector<HTMLElement>(FIRST_FIELD) ?? box.current;
    field?.focus({ preventScroll: true });
    intoRoom(box.current?.parentElement);
  }, []);
  return (
    <div className={`${styles.box} ${styles.enter}`} ref={box} tabIndex={-1}>
      {children}
    </div>
  );
}

type Mistake = {
  /** What came later was worked out over this receipt, so it goes back first. */
  held: boolean;
  fees: StandingFees;
  words: string | null;
  withdraw: () => void;
};
/** The last receipt as if it had never come in. */
function useMistake(charge: Charge): Mistake {
  const { save, today } = useStore();
  const ledger = useLedger();
  const last = lastHeld(charge);
  const fees = feesAgreedWith(ledger, { chargeId: charge.id, receiptId: last?.id });
  const without = withoutAgreedFees(
    withoutImported(withoutLastReceipt(ledger, charge.id), ledger),
    fees,
  );
  const did = formatMessage(copyPt.ledgerDidWithdraw, chargeLabel(charge, ledger).toLowerCase());
  const never = owedAfter(charge, { before: ledger, after: without, deed: "withdraw", today });
  return {
    held: hasLaterFacts(accountOf(ledger, charge)),
    fees,
    words:
      never &&
      [formatMessage(copyPt.ledgerIfWrong, never), undoneWords(fees)].filter(Boolean).join(" "),
    withdraw: () =>
      save(without, {
        text: didUndoWords(fees, did),
        extras: {
          saved: () => {
            forgetTyped(ledger.studentId, refundKey(charge.id));
            forgetTyped(ledger.studentId, refundPartKey(charge.id));
          },
        },
      }),
  };
}

function WayBack({
  label,
  onPress,
  isChosen,
  way,
}: {
  label: string;
  onPress: () => void;
  /** For the ones that open a box. */
  isChosen: boolean | undefined;
  way: OpenBox;
}): ReactElement {
  const { saving } = useStore();
  return (
    <Button
      aria-pressed={isChosen}
      data-way={way}
      disabled={saving}
      onClick={onPress}
      size="sm"
      type="button"
      variant="destructive-outline"
    >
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
