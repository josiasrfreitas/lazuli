"use client";

import { Button } from "@lazuli/ui/components/button";
import { Dialog, DialogBackdrop, DialogContent, DialogPortal } from "@lazuli/ui/components/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import { ArrowRight, FlaskConical } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";

import { DirectionA } from "./direction-a";
import { DirectionB } from "./direction-b";
import { DirectionC } from "./direction-c";
import { Choice, Pick } from "./fields";
import { SCENARIO_LABEL, SCENARIOS, type Scenario } from "./fixtures";
import { DIRECTIONS, SCREENS, STEPS, type Direction, type Step } from "./model";
import { useDraft, type DirectionProps } from "./use-draft";
import { firstField } from "./use-flow";
import styles from "./workshop.module.css";

/** Disposable workshop of the whole Novo aluno flow: three structures over the same draft. */

const ABOUT: Record<Direction, { name: string; idea: string }> = {
  a: {
    name: "Modal amplo",
    idea: "Seis etapas, progresso na linha do topo e uma coluna fixa à direita: documentos no cadastro, resumo no contrato.",
  },
  b: {
    name: "Tela cheia com trilho",
    idea: "Cinco etapas num trilho à esquerda, que mostra o que ficou combinado em cada uma. O resto da tela é formulário.",
  },
  c: {
    name: "Ficha em página própria",
    idea: "Quatro blocos numa folha só. O bloco pronto se recolhe em uma linha, e contrato e material formam um bloco com as cobranças mês a mês.",
  },
};

const DIRECTION_OPTIONS = DIRECTIONS.map((id) => ({ id, label: id.toUpperCase() }));
const SCENARIO_OPTIONS = SCENARIOS.map((id) => ({ id, label: SCENARIO_LABEL[id] }));

type WorkshopProps = {
  direction: Direction;
  step: Step;
  scenario: Scenario;
  controls: boolean;
};

/** What the address asks for; unknown values fall back to the first option. */
function fromAddress(): { direction: Direction; step: Step; scenario: Scenario } {
  const query = new URLSearchParams(window.location.search);
  return {
    direction: DIRECTIONS.find((item) => item === query.get("direcao")) ?? DIRECTIONS[0],
    step: STEPS.find((item) => item === query.get("etapa")) ?? STEPS[0],
    scenario: SCENARIOS.find((item) => item === query.get("cenario")) ?? SCENARIOS[0],
  };
}

/** Asking before discarding only makes sense when there is something written. */
const RELEVANT_NAME = 3;

const screenOf = (direction: Direction, step: Step): number =>
  Math.max(
    0,
    SCREENS[direction].findIndex((screen) => screen.steps.includes(step)),
  );

function Controls({
  direction,
  scenario,
  onDirection,
  onScenario,
}: {
  direction: Direction;
  scenario: Scenario;
  onDirection: (direction: Direction) => void;
  onScenario: (scenario: Scenario) => void;
}): ReactElement {
  return (
    <Popover>
      <PopoverTrigger className={styles.trigger} render={<Button size="sm" variant="secondary" />}>
        <FlaskConical aria-hidden="true" />
        Oficina · {direction.toUpperCase()}
      </PopoverTrigger>
      <PopoverContent side="top" size="lg">
        <PopoverTitle>{ABOUT[direction].name}</PopoverTitle>
        <p className="mt-1 text-muted-foreground">{ABOUT[direction].idea}</p>
        <div className="mt-4 grid gap-3">
          <Choice
            label="Direção"
            onChange={onDirection}
            options={DIRECTION_OPTIONS}
            value={direction}
          />
          <Pick
            label="Cenário"
            onChange={onScenario}
            options={SCENARIO_OPTIONS}
            size="sm"
            value={scenario}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Directions({ onOpen }: { onOpen: (direction: Direction) => void }): ReactElement {
  return (
    <div className={styles.index}>
      <h1>Novo aluno: três direções</h1>
      <p>Protótipo com dados fictícios. Nada é salvo.</p>
      <ul>
        {DIRECTIONS.map((id) => (
          <li key={id}>
            <h2>
              {id.toUpperCase()} · {ABOUT[id].name}
            </h2>
            <p>{ABOUT[id].idea}</p>
            <Button onClick={() => onOpen(id)} size="sm" variant="secondary">
              Abrir
              <ArrowRight aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NewStudentWorkshop(initial: WorkshopProps): ReactElement {
  const [direction, setDirection] = useState(initial.direction);
  const [step, setStep] = useState(initial.step);
  const [scenario, setScenario] = useState(initial.scenario);
  const [open, setOpen] = useState(true);
  const [finished, setFinished] = useState(false);
  const controller = useDraft(initial.scenario);
  const [leaving, setLeaving] = useState(false);
  const { load } = controller;

  useEffect(() => {
    const follow = (): void => {
      const next = fromAddress();
      setDirection(next.direction);
      setStep(next.step);
      setScenario(next.scenario);
      setFinished(false);
      setLeaving(false);
      setOpen(true);
      load(next.scenario);
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [load]);

  const show = (next: { direction?: Direction; step?: Step; scenario?: Scenario }): void => {
    const target = { direction, step, scenario, ...next };
    setDirection(target.direction);
    setStep(target.step);
    setScenario(target.scenario);
    const query = new URLSearchParams({
      direcao: target.direction,
      etapa: target.step,
      cenario: target.scenario,
      ...(initial.controls ? {} : { controles: "0" }),
    });
    window.history.replaceState(null, "", `?${query}`);
  };

  const close = (): void => {
    setOpen(false);
    setFinished(false);
    setLeaving(false);
  };
  const screens = SCREENS[direction];
  const props: DirectionProps = {
    direction,
    controller,
    screens,
    index: screenOf(direction, step),
    onIndex: (index) => show({ step: screens[index]?.steps[0] ?? "aluno" }),
    finished,
    onFinish: () => setFinished(true),
    onClose: close,
    leaving,
    onLeave: () => {
      if (!finished && controller.draft.student.name.trim().length >= RELEVANT_NAME)
        setLeaving(true);
      else close();
    },
    onStay: () => {
      setLeaving(false);
      firstField()?.focus({ preventScroll: true });
    },
  };
  const controls = initial.controls ? (
    <div className={styles.controls} data-direction={direction}>
      <Controls
        direction={direction}
        onDirection={(next) => show({ direction: next })}
        onScenario={(next) => {
          controller.load(next);
          show({ scenario: next });
        }}
        scenario={scenario}
      />
    </div>
  ) : null;

  if (!open)
    return (
      <Directions
        onOpen={(next) => {
          controller.load(scenario);
          show({ direction: next, step: STEPS[0] });
          setOpen(true);
        }}
      />
    );
  if (direction === "c")
    return (
      <div className={styles.pageHost}>
        <DirectionC key={scenario} {...props} />
        {controls}
      </div>
    );
  return (
    <Dialog onOpenChange={props.onLeave} open>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className={direction === "a" ? styles.wide : `bg-card ${styles.full}`}
          initialFocus={() =>
            firstField() ?? document.querySelector<HTMLElement>("[data-slot='dialog-content']")
          }
          key={direction}
          showCloseButton={false}
        >
          {direction === "a" ? (
            <DirectionA key={scenario} {...props} />
          ) : (
            <DirectionB key={scenario} {...props} />
          )}
          {controls}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
