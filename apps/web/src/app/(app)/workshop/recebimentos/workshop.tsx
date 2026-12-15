"use client";
import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DollarSign, Handshake, SlidersHorizontal } from "lucide-react";
import { parseAsBoolean, parseAsStringLiteral, useQueryState } from "nuqs";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  SegmentedControlItem,
  toastManager,
} from "@lazuli/ui";
import {
  COUNT_IDS,
  DIRECTION_IDS,
  DIRECTIONS,
  SCENARIO_IDS,
  SCENARIOS,
  type Count,
  type Direction,
  type Scenario,
} from "./model";
import { NegotiateDialog } from "./negotiate-dialog";
import { ReceiveDialog } from "./receive-dialog";
import styles from "./recebimentos.module.css";

const FORMS = ["receber", "negociar"] as const;
type Form = (typeof FORMS)[number];
const formQuery = parseAsStringLiteral(FORMS).withDefault("receber");
const directionQuery = parseAsStringLiteral(DIRECTION_IDS).withDefault("lista");
const countQuery = parseAsStringLiteral(COUNT_IDS).withDefault("1");
const scenarioQuery = parseAsStringLiteral(SCENARIO_IDS).withDefault("atraso");

export function ReceiptsWorkshop(): ReactElement {
  const [form, setForm] = useQueryState("form", formQuery);
  const [direction, setDirection] = useQueryState("direcao", directionQuery);
  const [count, setCount] = useQueryState("cobrancas", countQuery);
  const [scenario, setScenario] = useQueryState("situacao", scenarioQuery);
  const [bar] = useQueryState("barra", parseAsBoolean.withDefault(true));
  const [open, setOpen] = useState(true);
  const show = (next: Form): void => {
    void setForm(next);
    setOpen(true);
  };
  const close = (): void => setOpen(false);
  const finish = (title: string): void => {
    close();
    toastManager.add({ title, type: "success", timeout: 4000 });
  };
  const reopen =
    <T,>(set: (value: T) => Promise<URLSearchParams>) =>
    (value: T): void => {
      void set(value);
      setOpen(true);
    };
  return (
    <div className={styles.page}>
      <h1>Recebimentos</h1>
      <p className={styles.meta}>
        Protótipo com dados fictícios. Os formulários em uso não mudaram, e as taxas de cartão são
        de exemplo.
      </p>
      <div className={styles.pageActions}>
        <Button size="sm" onClick={() => show("receber")}>
          <DollarSign aria-hidden /> Registrar pagamento
        </Button>
        <Button size="sm" variant="secondary" onClick={() => show("negociar")}>
          <Handshake aria-hidden /> Negociar parcelas
        </Button>
      </div>
      {open && form === "receber" && (
        <ReceiveDialog
          key={`${direction}-${count}-${scenario}`}
          {...{ direction, count, scenario }}
          onClose={close}
          onDone={() => finish("Pagamento registrado")}
        />
      )}
      {open && form === "negociar" && (
        <NegotiateDialog
          key={count}
          count={count}
          onClose={close}
          onDone={() => finish("Acordo salvo")}
        />
      )}
      {bar && (
        <WorkshopBar
          {...{ form, direction, count, scenario }}
          setForm={show}
          setDirection={reopen(setDirection)}
          setCount={reopen(setCount)}
          setScenario={reopen(setScenario)}
        />
      )}
    </div>
  );
}

type BarProps = {
  form: Form;
  direction: Direction;
  count: Count;
  scenario: Scenario;
  setForm: (value: Form) => void;
  setDirection: (value: Direction) => void;
  setCount: (value: Count) => void;
  setScenario: (value: Scenario) => void;
};

const unsubscribe = (): void => {};
const noStore = (): (() => void) => unsubscribe;

/** Lives in the body so it stays above the open dialog. */
function WorkshopBar(props: BarProps): ReactElement | null {
  const mounted = useSyncExternalStore(
    noStore,
    () => true,
    () => false,
  );
  if (!mounted) return null;
  return createPortal(
    <div className={styles.bar}>
      <Popover>
        <PopoverTrigger render={<Button type="button" size="sm" variant="secondary" />}>
          <SlidersHorizontal aria-hidden />
          {props.form === "receber" ? DIRECTIONS[props.direction] : "Negociar"} · {props.count}
        </PopoverTrigger>
        <PopoverContent side="top" align="center" showArrow={false} size="menu">
          <div className={styles.barPanel}>
            <Choice label="Formulário" value={props.form} onChange={props.setForm}>
              <SegmentedControlItem value="receber">Registrar pagamento</SegmentedControlItem>
              <SegmentedControlItem value="negociar">Negociar</SegmentedControlItem>
            </Choice>
            {props.form === "receber" && (
              <Choice label="Direção" value={props.direction} onChange={props.setDirection}>
                {DIRECTION_IDS.map((id) => (
                  <SegmentedControlItem key={id} value={id}>
                    {DIRECTIONS[id]}
                  </SegmentedControlItem>
                ))}
              </Choice>
            )}
            <Choice label="Cobranças" value={props.count} onChange={props.setCount}>
              {COUNT_IDS.map((id) => (
                <SegmentedControlItem key={id} value={id}>
                  {id}
                </SegmentedControlItem>
              ))}
            </Choice>
            {props.form === "receber" && (
              <Choice label="Situação" value={props.scenario} onChange={props.setScenario}>
                {SCENARIO_IDS.map((id) => (
                  <SegmentedControlItem key={id} value={id}>
                    {SCENARIOS[id]}
                  </SegmentedControlItem>
                ))}
              </Choice>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>,
    document.body,
  );
}

function Choice<T extends string>({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={styles.barChoice}>
      <span className={styles.label}>{label}</span>
      <SegmentedControl
        size="sm"
        wrap
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          if (next) onChange(next as T);
        }}
      >
        {children}
      </SegmentedControl>
    </div>
  );
}
