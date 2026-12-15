"use client";

import { Button } from "@lazuli/ui/components/button";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import type { ReactElement } from "react";

import styles from "./actions.module.css";
import { money, payerOf, totals, type Draft } from "./model";
import motion from "./motion.module.css";
import type { Flow } from "./use-flow";

/** Leaving is confirmed in the same place of the actions, never in a second dialog. */
export function LeaveConfirmation({ flow }: { flow: Flow }): ReactElement {
  return (
    <div className={`${styles.actions} ${motion.enter}`} key="leave" role="alertdialog">
      <p className={styles.question}>Descartar o que foi preenchido?</p>
      <div className={styles.end}>
        <Button autoFocus onClick={flow.stay} variant="ghost">
          Continuar preenchendo
        </Button>
        <Button onClick={flow.leave} variant="destructive">
          Descartar
        </Button>
      </div>
    </div>
  );
}

/** Back, the secondary way out and the one primary action of the screen. */
export function Actions({
  flow,
  cancel = true,
}: {
  flow: Flow;
  /** Off when the page already shows Cancelar somewhere else. */
  cancel?: boolean;
}): ReactElement {
  if (flow.leaving && cancel) return <LeaveConfirmation flow={flow} />;
  return (
    <div className={styles.actions}>
      {flow.previous ? (
        <Button onClick={flow.previous} variant="ghost">
          <ArrowLeft aria-hidden="true" />
          Voltar
        </Button>
      ) : (
        <Button className={cancel ? undefined : "invisible"} onClick={flow.close} variant="ghost">
          Cancelar
        </Button>
      )}
      <div className={styles.end}>
        {flow.saveWithoutContract ? (
          <Button onClick={flow.saveWithoutContract} variant="ghost">
            Salvar sem contrato
          </Button>
        ) : null}
        <Button data-primary disabled={flow.blocked} onClick={flow.next}>
          {flow.last ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
          <span className={motion.value} key={flow.nextLabel}>
            {flow.nextLabel}
          </span>
        </Button>
      </div>
    </div>
  );
}

export function Finished({ draft, onClose }: { draft: Draft; onClose: () => void }): ReactElement {
  return (
    <div className={`${styles.finished} ${motion.enter}`}>
      <span className={`${styles.seal} ${motion.pop}`}>
        <Check aria-hidden="true" className="size-6" />
      </span>
      <h3>Cadastro de {draft.student.name} concluído</h3>
      <p>
        As cobranças de {money(totals(draft).total)} já estão no financeiro, em nome de{" "}
        {payerOf(draft).name}.
      </p>
      <div className={styles.end}>
        <Button onClick={onClose} variant="ghost">
          Fechar
        </Button>
        <Button onClick={onClose}>Abrir ficha do aluno</Button>
      </div>
    </div>
  );
}
