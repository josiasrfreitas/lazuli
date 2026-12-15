"use client";

import { Button } from "@lazuli/ui/components/button";
import { Dialog, DialogBackdrop, DialogContent, DialogPortal } from "@lazuli/ui/components/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import { FlaskConical } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { DirectionB } from "./direction-b";
import { Pick } from "./fields";
import { SCENARIO_LABEL, SCENARIOS, type Scenario } from "./fixtures";
import { SCREENS, STEPS, type PhoneStatus, type Step } from "./model";
import { useDraft, type DirectionProps, type DraftController } from "./use-draft";
import { firstField } from "./use-flow";
import styles from "./workshop.module.css";

/** Disposable workshop of the whole Novo aluno flow. */

const SCENARIO_OPTIONS = SCENARIOS.map((id) => ({ id, label: SCENARIO_LABEL[id] }));
const PHONE_LABEL: Record<PhoneStatus, string> = {
  generating: "Gerando",
  waiting: "Aguardando",
  received: "Recebido",
  expired: "Expirado",
};
const PHONE_STATUSES = Object.keys(PHONE_LABEL) as PhoneStatus[];
const PHONE_OPTIONS = PHONE_STATUSES.map((id) => ({ id, label: PHONE_LABEL[id] }));

type WorkshopProps = { step: Step; scenario: Scenario; controls: boolean };

/** What the address asks for; unknown values fall back to the first option. */
function fromAddress(): { step: Step; scenario: Scenario } {
  const query = new URLSearchParams(window.location.search);
  return {
    step: STEPS.find((item) => item === query.get("etapa")) ?? STEPS[0],
    scenario: SCENARIOS.find((item) => item === query.get("cenario")) ?? SCENARIOS[0],
  };
}

/** Asking before discarding only makes sense when there is something written. */
const RELEVANT_NAME = 3;

const screenOf = (step: Step): number =>
  Math.max(
    0,
    SCREENS.findIndex((screen) => screen.steps.includes(step)),
  );

function Controls({
  scenario,
  onScenario,
  controller,
}: {
  scenario: Scenario;
  onScenario: (scenario: Scenario) => void;
  controller: DraftController;
}): ReactElement {
  return (
    <Popover>
      <PopoverTrigger className={styles.trigger} render={<Button size="sm" variant="secondary" />}>
        <FlaskConical aria-hidden="true" />
        Oficina
      </PopoverTrigger>
      <PopoverContent side="top" size="lg">
        <PopoverTitle>Oficina · Novo aluno</PopoverTitle>
        <p className="mt-1 text-muted-foreground">Dados fictícios. Nada é salvo.</p>
        <div className="mt-4 grid gap-3">
          <Pick
            label="Cenário"
            onChange={onScenario}
            options={SCENARIO_OPTIONS}
            size="sm"
            value={scenario}
          />
          <Pick
            label="Estado do QR Code"
            onChange={controller.simulatePhone}
            options={PHONE_OPTIONS}
            placeholder="Simular o QR Code"
            size="sm"
            value={controller.phone?.status ?? null}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function NewStudentWorkshop(initial: WorkshopProps): ReactElement {
  const [step, setStep] = useState(initial.step);
  const [scenario, setScenario] = useState(initial.scenario);
  const [open, setOpen] = useState(true);
  const [finished, setFinished] = useState(false);
  const controller = useDraft(initial.scenario);
  const [leaving, setLeaving] = useState(false);
  const latest = useRef(controller);
  latest.current = controller;

  useEffect(() => {
    const follow = (): void => {
      const next = fromAddress();
      setStep(next.step);
      setScenario(next.scenario);
      setFinished(false);
      setLeaving(false);
      setOpen(true);
      latest.current.load(next.scenario);
    };
    const simulate = (event: Event): void => {
      const status = PHONE_STATUSES.find((item) => item === (event as CustomEvent<string>).detail);
      if (status) latest.current.simulatePhone(status);
    };
    window.addEventListener("popstate", follow);
    window.addEventListener("oficina:celular", simulate);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("oficina:celular", simulate);
    };
  }, []);

  const show = (next: { step?: Step; scenario?: Scenario }): void => {
    const target = { step, scenario, ...next };
    setStep(target.step);
    setScenario(target.scenario);
    const query = new URLSearchParams({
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
  const props: DirectionProps = {
    controller,
    screens: SCREENS,
    index: screenOf(step),
    onIndex: (index) => show({ step: SCREENS[index]?.steps[0] ?? "aluno" }),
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

  if (!open)
    return (
      <div className={styles.index}>
        <h1>Novo aluno</h1>
        <p>Protótipo com dados fictícios. Nada é salvo.</p>
        <Button
          onClick={() => {
            controller.load(scenario);
            show({ step: STEPS[0] });
            setOpen(true);
          }}
          size="sm"
        >
          Abrir
        </Button>
      </div>
    );
  return (
    <Dialog onOpenChange={props.onLeave} open>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          className={`bg-card ${styles.large}`}
          initialFocus={() =>
            firstField() ?? document.querySelector<HTMLElement>("[data-slot='dialog-content']")
          }
          showCloseButton={false}
        >
          <DirectionB key={scenario} {...props} />
          {initial.controls ? (
            <div className={styles.controls}>
              <Controls
                controller={controller}
                onScenario={(next) => {
                  controller.load(next);
                  show({ scenario: next });
                }}
                scenario={scenario}
              />
            </div>
          ) : null}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
