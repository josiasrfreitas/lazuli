"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button, Checkbox, cn, DialogBody, DialogFooter } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { Due, AddCharge, SingleCharge } from "./charges";
import { quoteLine, TODAY, type Charge } from "./model";
import {
  AmountEffect,
  AmountInput,
  CardTerms,
  DateField,
  feeApplies,
  MethodField,
  Money,
  ReceiptExtras,
  Reveal,
  shortStudent,
} from "./parts";
import { FooterButtons, TotalsLine } from "./totals";
import type { ReceiveState } from "./use-receive";
import styles from "./recebimentos.module.css";

/** Direction C: first what was paid, then how. One charge skips straight to the second. */
export function TwoQuestions({
  state,
  onClose,
}: {
  state: ReceiveState;
  onClose: () => void;
}): ReactElement {
  const [step, setStep] = useState<"what" | "how">(state.lines.length === 1 ? "how" : "what");
  const panel = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (moved) panel.current?.querySelector<HTMLElement>("input, [role=checkbox]")?.focus();
  }, [moved, step]);
  const go = (next: "what" | "how"): void => {
    setMoved(true);
    setStep(next);
  };
  return (
    <div
      key={step}
      ref={panel}
      className={styles.step}
      data-from={moved ? (step === "how" ? "right" : "left") : undefined}
    >
      {step === "what" ? (
        <WhatStep state={state} onClose={onClose} onNext={() => go("how")} />
      ) : (
        <HowStep state={state} onClose={onClose} onBack={() => go("what")} />
      )}
    </div>
  );
}

function WhatStep({
  state,
  onClose,
  onNext,
}: {
  state: ReceiveState;
  onClose: () => void;
  onNext: () => void;
}): ReactElement {
  const [payers] = useState(() => new Set(state.draft.items.map((charge) => charge.payer)));
  for (const charge of state.draft.items) payers.add(charge.payer);
  const all = [...state.draft.items, ...state.available];
  return (
    <>
      <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
        <h3 className={styles.question}>O que foi pago?</h3>
        {[...payers].map((payer) => (
          <section key={payer} className={styles.group} aria-label={payer}>
            {payers.size > 1 && (
              <div className={styles.groupHeading}>
                <h3>{payer}</h3>
              </div>
            )}
            <ul>
              {all
                .filter((charge) => charge.payer === payer)
                .toSorted(
                  (left, right) =>
                    left.dueDate.localeCompare(right.dueDate) || left.id.localeCompare(right.id),
                )
                .map((charge) => (
                  <CheckRow key={charge.id} charge={charge} state={state} />
                ))}
            </ul>
          </section>
        ))}
        <div className={styles.addLine}>
          <AddCharge state={state} startOpen={payers.size === 0} />
        </div>
      </DialogBody>
      <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
        <p className={cn(styles.totals, styles.meta)} aria-live="polite">
          {state.lines.length} {state.lines.length === 1 ? "cobrança" : "cobranças"} ·{" "}
          <Money cents={state.totals.receivedCents} className="text-foreground" />
        </p>
        <div className={styles.footerButtons}>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={state.lines.length === 0 || state.lines.some((line) => line.invalid)}
            onClick={onNext}
          >
            Continuar <ArrowRight aria-hidden />
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

function CheckRow({ charge, state }: { charge: Charge; state: ReceiveState }): ReactElement {
  const chosen = state.lines.find((line) => line.charge.id === charge.id);
  const line = chosen ?? quoteLine(charge, { date: TODAY, amount: undefined });
  const id = `pay-${charge.id}`;
  return (
    <li className={styles.checkRow} data-checked={chosen ? true : undefined}>
      <Checkbox
        id={id}
        name={id}
        checked={Boolean(chosen)}
        onCheckedChange={(checked) => {
          if (checked) state.add(charge);
          else state.removeNow(charge.id);
        }}
      />
      <label htmlFor={id}>
        <span>
          {charge.label} <span className={styles.meta}>{shortStudent(line)}</span>
        </span>
        <span className={styles.meta}>
          <Due line={line} short /> {chosen && <AmountEffect line={line} />}
        </span>
      </label>
      <div className={styles.rowAmount}>
        {chosen ? (
          <div className={styles.enter}>
            <AmountInput line={line} state={state} />
          </div>
        ) : (
          <span className={cn(styles.meta, styles.idleAmount, "font-numeric")}>
            {money(line.quote.settlementCents)}
          </span>
        )}
      </div>
    </li>
  );
}

function HowStep({
  state,
  onClose,
  onBack,
}: {
  state: ReceiveState;
  onClose: () => void;
  onBack: () => void;
}): ReactElement {
  const [only] = state.lines;
  return (
    <>
      <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
        {state.lines.length === 1 && only ? (
          <SingleCharge line={only} state={state} />
        ) : (
          <div className={styles.chosen}>
            <p className={styles.meta}>{state.lines.length} cobranças</p>
            <Money cents={state.totals.receivedCents} className={styles.chosenTotal} />
          </div>
        )}
        <h3 className={styles.question}>Como foi pago?</h3>
        <div className={styles.howFields}>
          <DateField state={state} />
          <MethodField state={state} />
        </div>
        {state.receipts.map((receipt) => (
          <div key={receipt.id} className={styles.howReceipt}>
            {state.receipts.length > 1 && (
              <p className={styles.howPayer}>
                {receipt.payer}
                <Money cents={receipt.receivedCents + receipt.feeCents} />
              </p>
            )}
            <Reveal open={feeApplies(state, receipt)}>
              <CardTerms receipt={receipt} state={state} totals={false} />
            </Reveal>
            <ReceiptExtras receipt={receipt} state={state} />
          </div>
        ))}
      </DialogBody>
      <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
        {state.totals.feeCents > 0 ? (
          <TotalsLine state={state} />
        ) : (
          <div className={styles.totals} />
        )}
        <FooterButtons
          state={state}
          onClose={onClose}
          back={
            <Button type="button" size="sm" variant="ghost" onClick={onBack}>
              <ArrowLeft aria-hidden />{" "}
              {state.lines.length === 1 ? "Outras cobranças" : "Cobranças"}
            </Button>
          }
        />
      </DialogFooter>
    </>
  );
}
