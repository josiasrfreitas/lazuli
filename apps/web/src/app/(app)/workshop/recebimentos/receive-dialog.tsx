"use client";
import { useRef, type ReactElement } from "react";
import {
  cn,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";
import { AddCharge, ChargeList, SingleCharge } from "./charges";
import type { Count, Direction, Scenario } from "./model";
import { CardTerms } from "./card-terms";
import { DateField, onCard, MethodField, Money, ReceiptExtras, Reveal } from "./parts";
import { useReceive, type ReceiveState } from "./use-receive";
import { FooterButtons, TotalsLine } from "./totals";
import { TwoQuestions } from "./two-questions";
import styles from "./recebimentos.module.css";

export const RECEIVE_FORM = "workshop-receive";

type Props = {
  direction: Direction;
  scenario: Scenario;
  count: Count;
  onClose: () => void;
  onDone: () => void;
};

export function ReceiveDialog(props: Props): ReactElement {
  const state = useReceive(props.scenario, props.count);
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      modal={false}
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          ref={popup}
          data-student-dialog-motion
          className={cn(
            "gap-0",
            props.direction === "lista" && "md:max-w-[47rem]",
            props.direction === "recibo" &&
              "md:transition-[opacity,scale,translate,max-width]! motion-reduce:transition-opacity!",
            props.direction === "recibo" &&
              (state.lines.length === 1 ? "md:max-w-[42rem]" : "md:max-w-[66rem]"),
            props.direction === "perguntas" && "md:max-w-[37rem]",
          )}
          initialFocus={() =>
            popup.current?.querySelector<HTMLInputElement>(
              'input[name^="received-"], input[name="search"]',
            ) ?? true
          }
        >
          <DialogHeader>
            <DialogTitle>Registrar pagamento</DialogTitle>
            <DialogDescription>{whoPaid(state)}</DialogDescription>
          </DialogHeader>
          <form
            id={RECEIVE_FORM}
            noValidate
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (!state.blocked) props.onDone();
            }}
          >
            {props.direction === "lista" && <SingleList state={state} onClose={props.onClose} />}
            {props.direction === "recibo" && (
              <ListAndReceipt state={state} onClose={props.onClose} />
            )}
            {props.direction === "perguntas" && (
              <TwoQuestions state={state} onClose={props.onClose} />
            )}
          </form>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function whoPaid(state: ReceiveState): string {
  const payers = [...new Set(state.receipts.map((receipt) => receipt.payer))];
  if (payers.length === 0) return "Busque a cobrança que foi paga.";
  return payers.length === 1 ? `Responsável: ${payers[0]}` : `${payers.length} responsáveis`;
}

/** Direction A: the list grows, "when and how" stays put right above the confirmation. */
function SingleList({
  state,
  onClose,
}: {
  state: ReceiveState;
  onClose: () => void;
}): ReactElement {
  const [only] = state.lines;
  const [receipt] = state.receipts;
  const oneReceipt = state.receipts.length === 1 ? receipt : undefined;
  return (
    <>
      <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
        {state.lines.length === 1 && only ? (
          <SingleCharge key={only.charge.id} line={only} state={state} />
        ) : (
          <ChargeList state={state} />
        )}
        <div className={styles.addLine}>
          <AddCharge
            key={String(state.lines.length === 0)}
            state={state}
            startOpen={state.lines.length === 0}
          />
        </div>
      </DialogBody>
      <div className={styles.band}>
        <div className={styles.bandFields}>
          <DateField state={state} />
          <MethodField state={state} />
        </div>
        {oneReceipt && (
          <>
            <Reveal open={onCard(state)}>
              <CardTerms receipt={oneReceipt} state={state} />
            </Reveal>
            <ReceiptExtras key={oneReceipt.id} receipt={oneReceipt} state={state} />
          </>
        )}
      </div>
      <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
        <TotalsLine state={state} />
        <FooterButtons state={state} onClose={onClose} />
      </DialogFooter>
    </>
  );
}

/** Direction B: the charges on the left, the receipt being written on the right. */
function ListAndReceipt({
  state,
  onClose,
}: {
  state: ReceiveState;
  onClose: () => void;
}): ReactElement {
  const [only] = state.lines;
  const [receipt] = state.receipts;
  const oneReceipt = state.receipts.length === 1 ? receipt : undefined;
  const single = state.lines.length === 1;
  return (
    <>
      <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
        <div className={styles.columns} data-many={!single || undefined}>
          <div className={styles.columnList}>
            {single && only ? (
              <>
                <SingleCharge key={only.charge.id} line={only} state={state} />
                <ReceiptTotals state={state} />
              </>
            ) : (
              <ChargeList state={state} />
            )}
            <div className={styles.addLine}>
              <AddCharge
                key={String(state.lines.length === 0)}
                state={state}
                startOpen={state.lines.length === 0}
              />
            </div>
          </div>
          <aside className={styles.paper} aria-label="Recibo">
            <DateField state={state} />
            <MethodField state={state} grid />
            {oneReceipt && (
              <>
                <Reveal open={onCard(state)}>
                  <CardTerms receipt={oneReceipt} state={state} />
                </Reveal>
                <ReceiptExtras key={oneReceipt.id} receipt={oneReceipt} state={state} />
              </>
            )}
            <Reveal open={!single}>
              <ReceiptTotals state={state} />
            </Reveal>
          </aside>
        </div>
      </DialogBody>
      <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
        <FooterButtons state={state} onClose={onClose} />
      </DialogFooter>
    </>
  );
}

/** With one charge its own field says the amount, so only the fee is news here. */
function ReceiptTotals({ state }: { state: ReceiveState }): ReactElement | null {
  const { totals, lines } = state;
  const several = lines.length > 1;
  if (!several && totals.feeCents === 0) return null;
  const parts = [
    {
      label: `${lines.length} cobranças`,
      cents: totals.balanceCents,
      sign: "",
      show: totals.balanceCents !== totals.chargedCents,
    },
    { label: "Juros", cents: totals.interestCents, sign: "+ ", show: totals.interestCents > 0 },
    {
      label: "Pontualidade",
      cents: totals.discountCents,
      sign: "− ",
      show: totals.discountCents > 0,
    },
    {
      label: "Fica em aberto",
      cents: totals.remainingCents,
      sign: "− ",
      show: totals.remainingCents > 0,
    },
  ];
  const fee = {
    label: "Taxa do cartão",
    cents: totals.feeCents,
    sign: "+ ",
    show: totals.feeCents > 0,
  };
  const rows = [...(several ? parts : []), fee].filter((row) => row.show);
  return (
    <dl className={styles.paperTotals} aria-live="polite">
      {rows.map((row) => (
        <div key={row.label} className={styles.enter}>
          <dt>{row.label}</dt>
          <dd>
            <Money cents={row.cents} sign={row.sign} />
          </dd>
        </div>
      ))}
      <div className={styles.paperTotal}>
        <dt>{totals.feeCents > 0 ? "Aluno paga" : "Total"}</dt>
        <dd>
          <Money cents={totals.chargedCents} />
        </dd>
      </div>
      {totals.feeCents > 0 && (
        <div className={styles.enter}>
          <dt>Escola recebe</dt>
          <dd>
            <Money cents={totals.schoolCents} />
          </dd>
        </div>
      )}
    </dl>
  );
}
