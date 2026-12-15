"use client";

import { Button } from "@lazuli/ui/components/button";
import { DialogTitle } from "@lazuli/ui/components/dialog";
import { Check, X } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import { Actions, Finished } from "./actions";
import { ClassSection } from "./class-section";
import { ContractScreen, type Folded } from "./contract-screen";
import styles from "./direction-b.module.css";
import { Documents } from "./documents";
import form from "./form.module.css";
import type { Draft, Screen } from "./model";
import motion from "./motion.module.css";
import { AddressSection, GuardianSection, StudentSection } from "./person-sections";
import { PendingReview } from "./review";
import scale from "./scale.module.css";
import { enrollmentFacts, Facts, stepOutcome, Total } from "./summary";
import type { DirectionProps, DraftController } from "./use-draft";
import { useFlow, useStepFocus, type Flow } from "./use-flow";
import { Value } from "./fields";

/** The steps and what was agreed in each one. The open step shows no result: it is being written. */
function Trail({
  screens,
  index,
  draft,
  reached,
  go,
}: {
  screens: readonly Screen[];
  index: number;
  draft: Draft;
  reached: (position: number) => boolean;
  go: Flow["go"];
}): ReactElement {
  return (
    <ol aria-label="Etapas do cadastro" className={styles.trail}>
      {screens.map((screen, position) => {
        const done = reached(position);
        const outcome = done ? stepOutcome(draft, screen.steps) : "";
        return (
          <li data-done={done || undefined} key={screen.id}>
            <button
              aria-current={position === index ? "step" : undefined}
              onClick={() => go(position)}
              type="button"
            >
              <span className={styles.marker}>
                {done ? (
                  <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} />
                ) : (
                  position + 1
                )}
              </span>
              <span className={styles.step}>
                <strong>{screen.label}</strong>
                {outcome ? (
                  <small title={outcome}>
                    <Value>{outcome}</Value>
                  </small>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The enrollment read as a document: the step on the left, its facts in line on the right. */
function Review({ controller }: { controller: DraftController }): ReactElement {
  return (
    <div className={styles.review}>
      <PendingReview controller={controller} documentsHere={false} />
      <div className={styles.sheet}>
        {enrollmentFacts(controller.draft).map((group) => (
          <section aria-label={group.title} key={group.step}>
            <h3>{group.title}</h3>
            <Facts facts={group.facts} only={group.title} />
          </section>
        ))}
      </div>
    </div>
  );
}

function ScreenFields({
  screen,
  controller,
  folded,
  onFold,
}: {
  screen: Screen | undefined;
  controller: DraftController;
  folded: Folded;
  onFold: (folded: Folded) => void;
}): ReactElement {
  const fields: Record<string, () => ReactNode> = {
    aluno: () => (
      <>
        <StudentSection {...controller} />
        <GuardianSection {...controller} />
        <AddressSection {...controller} />
        <div className={styles.phoneDocuments}>
          <Documents controller={controller} />
        </div>
      </>
    ),
    pedagogico: () => <ClassSection {...controller} />,
    contrato: () => <ContractScreen controller={controller} folded={folded} onFold={onFold} />,
    conferir: () => <Review controller={controller} />,
  };
  return <>{fields[screen?.id ?? "aluno"]?.()}</>;
}

/** One large modal: the left trail holds progress, results, papers and total; the rest is form. */
export function DirectionB(props: DirectionProps): ReactElement {
  const { controller, screens, index } = props;
  const flow = useFlow(props);
  const [folded, setFolded] = useState<Folded>([]);
  useStepFocus(index);
  if (props.finished) return <Finished draft={controller.draft} onClose={props.onClose} />;
  return (
    <div className={`${styles.frame} ${scale.scale}`} data-new-student="b">
      <aside className={styles.rail}>
        <DialogTitle>Novo aluno</DialogTitle>
        <Trail
          draft={controller.draft}
          go={flow.go}
          index={index}
          reached={(position) => position < index}
          screens={screens}
        />
        <div className={styles.papers}>
          <Documents controller={controller} />
        </div>
        {index >= 2 ? (
          <div className={`${styles.money} ${motion.enter}`}>
            <Total draft={controller.draft} />
          </div>
        ) : null}
      </aside>
      <div className={styles.stage}>
        <form
          className={`${styles.main} scrollbar-subtle`}
          key={screens[index]?.id}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            flow.next();
          }}
        >
          <div
            className={`${form.canvas} ${motion.step} ${styles.canvas}`}
            data-back={flow.back}
            data-current="true"
            data-screen={screens[index]?.id}
            data-usable
          >
            <ScreenFields
              controller={controller}
              folded={folded}
              onFold={setFolded}
              screen={screens[index]}
            />
          </div>
          <button className="sr-only" tabIndex={-1} type="submit">
            Avançar
          </button>
        </form>
        <footer className={styles.footer}>
          <div className={styles.canvas}>
            <Actions flow={flow} />
          </div>
        </footer>
      </div>
      <Button
        aria-label="Fechar"
        className={styles.close}
        onClick={flow.close}
        size="icon-sm"
        variant="ghost"
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
