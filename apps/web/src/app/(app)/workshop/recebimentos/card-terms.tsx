"use client";
import { useId, type ReactElement } from "react";
import { RotateCcw } from "lucide-react";
import { CARD_FEE_BEARERS, type CardFeeBearer } from "@lazuli/domain";
import {
  Button,
  Field,
  FieldError,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { configuredRate, MAX_CARD_TIMES } from "./model";
import { Money } from "./parts";
import type { Receipt, ReceiveState } from "./use-receive";
import styles from "./recebimentos.module.css";

/** Every card receipt says in how many times; the fee only exists when there are books in it. */
export function CardTerms({
  receipt,
  state,
}: {
  receipt: Receipt;
  state: ReceiveState;
}): ReactElement {
  return (
    <div className={styles.card}>
      <div className={styles.cardFields}>
        <TimesField receipt={receipt} state={state} chargedCents={receipt.chargedCents} />
        {receipt.feeBaseCents > 0 && (
          <>
            <FeeField receipt={receipt} state={state} />
            <BearerField receipt={receipt} state={state} />
          </>
        )}
      </div>
      <p className={styles.cardNote}>
        <FeeNote receipt={receipt} />
      </p>
    </div>
  );
}

function FeeField({ receipt, state }: { receipt: Receipt; state: ReceiveState }): ReactElement {
  const { card } = receipt;
  const terms = { times: card.times, bearer: card.bearer };
  return (
    <div className={styles.pctField}>
      <Field>
        <Label>Taxa do cartão</Label>
        <div className={styles.pctInput}>
          <Input
            name={`card-fee-${receipt.id}`}
            autoComplete="off"
            inputMode="decimal"
            placeholder="10"
            size="sm"
            className="font-numeric"
            value={card.pctText}
            invalid={receipt.feeInvalid}
            onChange={(event) => state.setCard(receipt.id, { ...terms, pct: event.target.value })}
          />
          <span aria-hidden>%</span>
          {card.source === "edited" && (
            <span className={styles.enter}>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Voltar à taxa configurada"
                onClick={() => state.setCard(receipt.id, { ...terms, pct: null })}
              >
                <RotateCcw aria-hidden />
              </Button>
            </span>
          )}
        </div>
        {receipt.feeInvalid && <FieldError match>Use de 0 a 99,99%.</FieldError>}
      </Field>
    </div>
  );
}

const BEARERS: Record<CardFeeBearer, string> = { STUDENT: "Aluno", SCHOOL: "Escola" };

function BearerField({ receipt, state }: { receipt: Receipt; state: ReceiveState }): ReactElement {
  const label = useId();
  const { card } = receipt;
  return (
    <div className={styles.bearerField}>
      <span id={label} className={styles.label}>
        Quem paga a taxa
      </span>
      <SegmentedControl
        size="sm"
        aria-labelledby={label}
        value={card.bearer}
        onValueChange={(value) => {
          const bearer = CARD_FEE_BEARERS.find((entry) => entry === value);
          if (bearer)
            state.setCard(receipt.id, {
              times: card.times,
              pct: card.source === "edited" ? card.pctText : null,
              bearer,
            });
        }}
      >
        {CARD_FEE_BEARERS.map((bearer) => (
          <SegmentedControlItem key={bearer} value={bearer}>
            {BEARERS[bearer]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

/** The percentage is taken from what goes on the card, so both ends of the sum are named. */
function FeeNote({ receipt }: { receipt: Receipt }): ReactElement {
  const { card, feeBaseCents, feeCents, receivedCents } = receipt;
  if (feeBaseCents === 0) return <>Mensalidade não tem taxa de cartão.</>;
  if (receipt.feeInvalid) return <>{FEE_SOURCE[card.source]}</>;
  const only = feeBaseCents === receivedCents ? "" : ", só livros";
  if (card.bearer === "SCHOOL")
    return (
      <>
        {FEE_SOURCE[card.source]} A escola arca com {money(feeCents)} ({card.pctText}% de{" "}
        {money(feeBaseCents)}
        {only}).
      </>
    );
  return (
    <>
      {FEE_SOURCE[card.source]} A operadora desconta {card.pctText}% de{" "}
      {money(feeBaseCents + feeCents)}
      {only && " (só livros)"} e sobram {money(feeBaseCents)}.
    </>
  );
}

const FEE_SOURCE: Record<Receipt["card"]["source"], string> = {
  agreed: "Taxa combinada na matrícula.",
  configured: "Taxa dos Ajustes para este parcelamento.",
  edited: "Taxa alterada só neste pagamento.",
};

export function FeeSplit({
  chargedCents,
  schoolCents,
}: {
  chargedCents: number;
  schoolCents: number;
}): ReactElement {
  return (
    <dl className={styles.split} aria-live="polite">
      <div>
        <dt>Aluno paga</dt>
        <dd>
          <Money cents={chargedCents} />
        </dd>
      </div>
      <div>
        <dt>Escola recebe</dt>
        <dd>
          <Money cents={schoolCents} />
        </dd>
      </div>
    </dl>
  );
}

function TimesField({
  receipt,
  state,
  chargedCents,
}: {
  receipt: Receipt;
  state: ReceiveState;
  chargedCents: number;
}): ReactElement {
  const times = receipt.card.times;
  const label = (count: number): string =>
    count === 1 ? "À vista" : `${count}× de ${money(Math.floor(chargedCents / count))}`;
  return (
    <div className={styles.timesField}>
      <Field>
        <Label>No cartão</Label>
        <Select
          value={String(times)}
          onValueChange={(value) =>
            state.setCard(receipt.id, {
              times: Number(value),
              pct: null,
              bearer: receipt.card.bearer,
            })
          }
        >
          <SelectTrigger size="sm" aria-label="Parcelas no cartão">
            <SelectValue>{() => label(times)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: MAX_CARD_TIMES }, (_slot, index) => (
              <SelectItem key={index} value={String(index + 1)}>
                {index === 0 ? "À vista" : `${index + 1}×`}
                {receipt.feeBaseCents > 0 &&
                  ` · ${configuredRate(index + 1).toLocaleString("pt-BR")}%`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
