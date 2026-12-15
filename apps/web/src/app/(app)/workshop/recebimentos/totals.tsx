"use client";
import type { ReactElement, ReactNode } from "react";
import { Check } from "lucide-react";
import { Button, cn } from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { FeeSplit } from "./card-terms";
import { Money } from "./parts";
import type { ReceiveState } from "./use-receive";
import styles from "./recebimentos.module.css";

function SubmitButton({ state }: { state: ReceiveState }): ReactElement {
  return (
    <Button type="submit" size="sm" disabled={state.blocked}>
      {state.totals.feeCents > 0 || state.draft.items.length === 0 ? (
        "Registrar pagamento"
      ) : (
        <span key={state.totals.receivedCents} className={styles.value}>
          Registrar {money(state.totals.receivedCents)}
        </span>
      )}
      <Check aria-hidden />
    </Button>
  );
}

export function FooterButtons({
  state,
  onClose,
  back,
}: {
  state: ReceiveState;
  onClose: () => void;
  back?: ReactNode;
}): ReactElement {
  return (
    <div className={styles.footerButtons}>
      {back ?? (
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      )}
      <SubmitButton state={state} />
    </div>
  );
}

/** Only totals nobody can read elsewhere: nothing for one plain charge. */
export function TotalsLine({ state }: { state: ReceiveState }): ReactElement {
  const { totals, lines } = state;
  if (totals.feeCents > 0)
    return (
      <div className={styles.totals}>
        <FeeSplit chargedCents={totals.chargedCents} schoolCents={totals.schoolCents} />
      </div>
    );
  if (lines.length < 2) return <div className={styles.totals} />;
  return (
    <p className={cn(styles.totals, styles.meta)} aria-live="polite">
      {lines.length} cobranças
      {totals.interestCents > 0 && (
        <>
          {" · "}
          <Money cents={totals.interestCents} /> de juros
        </>
      )}
      {totals.remainingCents > 0 && (
        <>
          {" · faltam "}
          <Money cents={totals.remainingCents} />
        </>
      )}
    </p>
  );
}
