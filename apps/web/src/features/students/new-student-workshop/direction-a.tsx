"use client";

import { Button } from "@lazuli/ui/components/button";
import { DialogTitle } from "@lazuli/ui/components/dialog";
import { Check, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { Actions, Finished } from "./actions";
import { BooksSection } from "./books-section";
import { ClassSection } from "./class-section";
import { PayerSection, TermSection, TuitionSection } from "./contract-sections";
import styles from "./direction-a.module.css";
import { Documents } from "./documents";
import form from "./form.module.css";
import { issuesOf, type Screen, type Step } from "./model";
import motion from "./motion.module.css";
import { AddressSection, GuardianSection, StudentSection } from "./person-sections";
import { PendingReview } from "./review";
import { enrollmentFacts, Facts, LiveSummary, Total } from "./summary";
import type { DirectionProps, DraftController } from "./use-draft";
import { useFlow, useStepFocus, type Flow } from "./use-flow";

/** Six equal segments across the modal: the header line is the progress. */
function Progress({
  screens,
  index,
  go,
}: {
  screens: readonly Screen[];
  index: number;
  go: Flow["go"];
}): ReactElement {
  return (
    <ol aria-label="Etapas do cadastro" className={styles.progress}>
      {screens.map((screen, position) => (
        <li data-state={position < index ? "done" : undefined} key={screen.id}>
          <button
            aria-current={position === index ? "step" : undefined}
            onClick={() => go(position)}
            type="button"
          >
            <span className={styles.marker}>
              {position < index ? (
                <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} />
              ) : (
                position + 1
              )}
            </span>
            <span className={styles.name}>{screen.label}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Review({ controller }: { controller: DraftController }): ReactElement {
  const groups = enrollmentFacts(controller.draft);
  const people = groups.slice(0, 2);
  const agreement = groups.slice(2);
  return (
    <div className={styles.review}>
      {[people, agreement].map((column, position) => (
        <div key={position}>
          {column.map((group) => (
            <section aria-label={group.title} key={group.step}>
              <h3 className={form.title}>{group.title}</h3>
              <Facts facts={group.facts} only={group.title} />
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

function StepFields({
  step,
  controller,
}: {
  step: Step;
  controller: DraftController;
}): ReactElement {
  const fields: Record<Step, () => ReactNode> = {
    aluno: () => (
      <>
        <StudentSection {...controller} />
        <GuardianSection {...controller} />
      </>
    ),
    endereco: () => <AddressSection {...controller} />,
    pedagogico: () => <ClassSection {...controller} view="grid" />,
    contrato: () => (
      <>
        <PayerSection {...controller} />
        <TermSection {...controller} />
        <TuitionSection {...controller} />
      </>
    ),
    material: () => <BooksSection {...controller} />,
    conferir: () => <Review controller={controller} />,
  };
  return <>{fields[step]()}</>;
}

/** The right column has one subject per moment: the papers, then the money, then what is missing. */
function SideColumn({
  step,
  controller,
}: {
  step: Step;
  controller: DraftController;
}): ReactElement | null {
  if (step === "pedagogico") return null;
  if (step === "aluno" || step === "endereco")
    return (
      <aside className={styles.side} key="documents">
        <Documents controller={controller} layout="panel" />
      </aside>
    );
  if (step === "conferir")
    return (
      <aside className={`${styles.side} ${styles.closing}`} key="pending">
        <PendingReview controller={controller} documentsHere />
        <Total draft={controller.draft} />
      </aside>
    );
  return (
    <aside className={styles.side} key="summary">
      <LiveSummary draft={controller.draft} />
    </aside>
  );
}

/** A · Wide modal: one page per step, progress across the top and one fixed column on the right. */
export function DirectionA(props: DirectionProps): ReactElement {
  const { controller, screens, index } = props;
  const flow = useFlow(props);
  useStepFocus(index);
  const step = screens[index]?.steps[0] ?? "aluno";
  if (props.finished) return <Finished draft={controller.draft} onClose={props.onClose} />;
  return (
    <div className={styles.frame} data-new-student="a">
      <header className={styles.header}>
        <DialogTitle>Novo aluno</DialogTitle>
        <Progress go={flow.go} index={index} screens={screens} />
        <Button aria-label="Fechar" onClick={flow.close} size="icon-sm" variant="ghost">
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className={styles.body} data-wide={step === "pedagogico" || undefined}>
        <form
          className={`${styles.main} scrollbar-subtle`}
          id="novo-aluno"
          key={step}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            flow.next();
          }}
        >
          <div
            className={`${form.canvas} ${motion.step}`}
            data-back={flow.back}
            data-current="true"
            data-usable
          >
            <StepFields controller={controller} step={step} />
          </div>
          <button className="sr-only" tabIndex={-1} type="submit">
            Avançar
          </button>
        </form>
        <SideColumn controller={controller} step={step} />
      </div>
      <footer className={styles.footer} data-pending={issuesOf(controller.draft).length}>
        <Actions flow={flow} />
      </footer>
    </div>
  );
}
