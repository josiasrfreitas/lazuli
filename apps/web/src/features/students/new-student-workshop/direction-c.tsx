"use client";

import { Button } from "@lazuli/ui/components/button";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";

import { Actions, Finished, LeaveConfirmation } from "./actions";
import { BooksSection } from "./books-section";
import { Charges } from "./charges";
import { ClassSection } from "./class-section";
import { PayerSection, TermSection, TuitionSection } from "./contract-sections";
import styles from "./direction-c.module.css";
import { Documents } from "./documents";
import { Value } from "./fields";
import form from "./form.module.css";
import { money, totals, type Draft, type Screen } from "./model";
import motion from "./motion.module.css";
import { AddressSection, GuardianSection, StudentSection } from "./person-sections";
import { PendingReview } from "./review";
import { stepOutcome } from "./summary";
import type { DirectionProps, DraftController } from "./use-draft";
import { firstField, useFlow } from "./use-flow";

/** The block opens first (`--lz-duration-slow`); only then its height is known. */
const OPENING_MS = 300;

/** The closed block in one line: the same names the review would repeat, read in place. */
function outcomeOf(draft: Draft, screen: Screen): string {
  if (screen.id === "aluno")
    return [
      stepOutcome(draft, ["aluno"]),
      draft.guardian.name && `responsável ${draft.guardian.name}`,
      draft.address.street && `${draft.address.street}, ${draft.address.number}`,
    ]
      .filter(Boolean)
      .join(" · ");
  if (screen.id === "contrato")
    return `${stepOutcome(draft, screen.steps)} · total ${money(totals(draft).total)}`;
  return stepOutcome(draft, screen.steps);
}

function Closing({ controller }: { controller: DraftController }): ReactElement {
  return (
    <div className={styles.closing}>
      <PendingReview controller={controller} documentsHere />
      <Charges draft={controller.draft} />
    </div>
  );
}

function BlockFields({
  id,
  controller,
}: {
  id: string;
  controller: DraftController;
}): ReactElement {
  const fields: Record<string, () => ReactNode> = {
    aluno: () => (
      <>
        <Documents controller={controller} layout="strip" />
        <div className={styles.pair}>
          <StudentSection {...controller} />
          <GuardianSection {...controller} />
        </div>
        <AddressSection {...controller} />
      </>
    ),
    pedagogico: () => <ClassSection {...controller} view="grid" />,
    contrato: () => (
      <>
        <div className={styles.pair}>
          <div className={form.canvas} data-tight>
            <PayerSection {...controller} />
            <TermSection {...controller} />
            <TuitionSection {...controller} />
          </div>
          <div className={form.canvas} data-tight>
            <BooksSection {...controller} />
          </div>
        </div>
        <Charges draft={controller.draft} />
      </>
    ),
    conferir: () => <Closing controller={controller} />,
  };
  return <>{fields[id]?.()}</>;
}

/** C · Own page: one sheet with four blocks. The open one is form; the others are their own line. */
export function DirectionC(props: DirectionProps): ReactElement {
  const { controller, screens, index } = props;
  const flow = useFlow(props);
  const open = useRef<HTMLElement>(null);
  useEffect(() => {
    firstField()?.focus({ preventScroll: true });
    const settle = window.setTimeout(() => {
      open.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, OPENING_MS);
    return () => window.clearTimeout(settle);
  }, [index]);
  if (props.finished) return <Finished draft={controller.draft} onClose={props.onClose} />;
  return (
    <div className={styles.page} data-new-student="c">
      <header className={styles.header}>
        <h1>Novo aluno</h1>
        {flow.leaving ? (
          <div>
            <LeaveConfirmation flow={flow} />
          </div>
        ) : (
          <Button onClick={flow.close} size="sm" variant="ghost">
            Cancelar
          </Button>
        )}
      </header>
      <div className={styles.sheet}>
        {screens.map((screen, position) => {
          const current = position === index;
          const done = position < index;
          const outcome = done ? outcomeOf(controller.draft, screen) : "";
          return (
            <section
              className={styles.block}
              data-current={current}
              data-done={done || undefined}
              key={screen.id}
              ref={current ? open : undefined}
            >
              <h2>
                <button
                  aria-current={current ? "step" : undefined}
                  aria-expanded={current}
                  onClick={() => flow.go(position)}
                  type="button"
                >
                  <span className={styles.marker}>
                    {done ? (
                      <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} />
                    ) : (
                      position + 1
                    )}
                  </span>
                  <span className={styles.name}>{screen.label}</span>
                  <span className={styles.outcome} title={outcome}>
                    {outcome ? <Value>{outcome}</Value> : null}
                  </span>
                  <ChevronDown aria-hidden="true" className={styles.chevron} />
                </button>
              </h2>
              <div className={motion.expand} data-open={current}>
                <div>
                  <form
                    className={styles.fields}
                    data-usable={current || undefined}
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault();
                      flow.next();
                    }}
                  >
                    <div className={form.canvas} data-tight>
                      <BlockFields controller={controller} id={screen.id} />
                    </div>
                    <button className="sr-only" tabIndex={-1} type="submit">
                      Avançar
                    </button>
                  </form>
                  {current ? (
                    <div className={styles.actions}>
                      <Actions cancel={false} flow={flow} />
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
