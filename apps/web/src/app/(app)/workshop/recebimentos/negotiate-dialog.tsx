"use client";
import { useRef, useState, type ReactElement } from "react";
import { CalendarClock, Check, FileText, ListChecks, Plus, X } from "lucide-react";
import {
  Button,
  Checkbox,
  cn,
  CurrencyInput,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  Field,
  FieldError,
  FormSection,
  Input,
  Label,
  Switch,
  Textarea,
} from "@lazuli/ui";
import { formatBRLFromCents as money } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { Due } from "./charges";
import { negotiable, quoteLine, TODAY, type Count, type Line } from "./model";
import { Money, Reveal, shortStudent } from "./parts";
import styles from "./recebimentos.module.css";
import negotiation from "./negotiate.module.css";

const FORM = "workshop-negotiate";
const MIN_REASON = 3;
type Mode = "keep" | "reduce" | "forgive";
type Errors = Partial<Record<"action" | "until" | "reason", string | undefined>>;

const charges = (line: Line): number => line.quote.outstandingChargesCents;
const owed = (line: Line): number => line.quote.balanceCents + line.quote.newInterestCents;

type State = {
  lines: Line[];
  chosen: Line[];
  mode: Mode;
  amounts: Record<string, number | null>;
  withDate: boolean;
  onlyDate: boolean;
  until: string;
  reason: string;
  errors: Errors;
  chargesCents: number;
  reducedCents: number;
  beforeCents: number;
  validDate: string | null;
  acts: boolean;
  reduction: (line: Line) => number;
  tooMuch: (line: Line) => boolean;
  check: () => boolean;
  setAmount: (id: string, value: number | null) => void;
  setMode: (next: Mode) => void;
  setExtend: (next: boolean) => void;
  setUntil: (value: string) => void;
  setReason: (value: string) => void;
  toggle: (id: string, on: boolean) => void;
};

function problems(agreement: {
  acts: boolean;
  tooMuch: boolean;
  lateDate: boolean;
  reason: string;
}): Errors {
  const next: Errors = {};
  if (!agreement.acts)
    next.action = "Escolha reduzir ou perdoar encargos, ou dê um novo vencimento.";
  if (agreement.tooMuch) next.action = "A redução não pode passar dos encargos.";
  if (!agreement.lateDate) next.until = "Informe uma data depois de hoje.";
  if (agreement.reason.trim().length < MIN_REASON) next.reason = "Descreva o que foi combinado.";
  return next;
}

const afterToday = (text: string): boolean => (parseDateBR(text) ?? "") > TODAY;

function useNegotiation(count: Count): State {
  const [lines] = useState(() =>
    negotiable().map((charge) => quoteLine(charge, { date: TODAY, amount: undefined })),
  );
  const [selected, setSelected] = useState(() =>
    lines.slice(0, Number(count)).map((line) => line.charge.id),
  );
  const [mode, setMode] = useState<Mode>("keep");
  const [amounts, setAmounts] = useState<Record<string, number | null>>({});
  const [extend, setExtend] = useState(false);
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const chosen = lines.filter((line) => selected.includes(line.charge.id));
  const chargesCents = chosen.reduce((total, line) => total + charges(line), 0);
  const reduction = (line: Line): number => {
    if (mode === "keep") return 0;
    return mode === "forgive" ? charges(line) : (amounts[line.charge.id] ?? 0);
  };
  const tooMuch = (line: Line): boolean => reduction(line) > charges(line);
  const reducedCents = chosen.reduce((total, line) => total + reduction(line), 0);
  // Without charges there is nothing to reduce: only a new due date can be agreed.
  const onlyDate = chosen.length > 0 && chargesCents === 0;
  const withDate = extend || onlyDate;
  const check = (): boolean => {
    const next = problems({
      acts: reducedCents > 0 || withDate,
      tooMuch: chosen.some((line) => tooMuch(line)),
      lateDate: !withDate || afterToday(until),
      reason,
    });
    setErrors(next);
    return Object.keys(next).length === 0;
  };
  return {
    lines,
    chosen,
    mode,
    amounts,
    withDate,
    onlyDate,
    until,
    reason,
    errors,
    chargesCents,
    reducedCents,
    beforeCents: chosen.reduce((total, line) => total + owed(line), 0),
    validDate: withDate && afterToday(until) ? until : null,
    reduction,
    tooMuch,
    check,
    acts: reducedCents > 0 || withDate,
    setAmount: (id: string, value: number | null) => {
      setAmounts((now) => ({ ...now, [id]: value }));
      setErrors((now) => ({ ...now, action: undefined }));
    },
    setMode: (next: Mode) => {
      setMode(next);
      setErrors((now) => ({ ...now, action: undefined }));
    },
    setExtend: (next: boolean) => {
      setExtend(next);
      setErrors((now) => ({ ...now, action: undefined, until: undefined }));
    },
    setUntil: (value: string) => {
      setUntil(maskDateBR(value));
      setErrors((now) => ({ ...now, until: undefined }));
    },
    setReason: (value: string) => {
      setReason(value);
      setErrors((now) => ({ ...now, reason: undefined }));
    },
    toggle: (id: string, on: boolean) =>
      setSelected((now) => (on ? [...now, id] : now.filter((entry) => entry !== id))),
  };
}

export function NegotiateDialog({
  count,
  onClose,
  onDone,
}: {
  count: Count;
  onClose: () => void;
  onDone: () => void;
}): ReactElement {
  const state = useNegotiation(count);
  const popup = useRef<HTMLDivElement>(null);
  const people = new Set(state.chosen.map((line) => line.charge.student));
  return (
    <Dialog
      open
      modal={false}
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          ref={popup}
          data-student-dialog-motion
          className="gap-0 md:max-w-[60rem]"
          initialFocus={() =>
            popup.current?.querySelector<HTMLInputElement>('input[name="charges-mode"]:checked') ??
            true
          }
        >
          <DialogHeader>
            <DialogTitle>Negociar parcelas</DialogTitle>
            <DialogDescription>
              {people.size === 1 ? [...people][0] : `${people.size} alunos`}
            </DialogDescription>
          </DialogHeader>
          <NegotiateForm
            state={state}
            several={people.size > 1}
            onClose={onClose}
            onDone={onDone}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function focusFirstError(form: HTMLFormElement): void {
  globalThis.requestAnimationFrame(() => {
    const target =
      form.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      form.querySelector<HTMLElement>('input[name="charges-mode"]:checked');
    target?.focus();
  });
}

function NegotiateForm({
  state,
  several,
  onClose,
  onDone,
}: {
  state: State;
  several: boolean;
  onClose: () => void;
  onDone: () => void;
}): ReactElement {
  return (
    <form
      id={FORM}
      noValidate
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (state.check()) onDone();
        else focusFirstError(event.currentTarget);
      }}
    >
      <DialogBody className="flex flex-col gap-1 pt-4 pb-2">
        <div className={negotiation.columns}>
          <div className={negotiation.left}>
            <Parcels state={state} several={several} />
            {state.chargesCents > 0 && <ChargesChoice state={state} />}
          </div>
          <div className={negotiation.right}>
            <NewDueDate state={state} />
            <Reason state={state} />
          </div>
        </div>
      </DialogBody>
      <DialogFooter className="mt-0 items-center border-t border-border pt-3.5 max-md:flex-col max-md:items-stretch max-md:gap-2.5">
        <Outcome state={state} />
        <div className={styles.footerButtons}>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" size="sm" disabled={state.chosen.length === 0 || !state.acts}>
            Confirmar acordo <Check aria-hidden />
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: typeof FileText;
  children: string;
}): ReactElement {
  return (
    <span className="flex items-center gap-2">
      <Icon className="size-4" aria-hidden /> {children}
    </span>
  );
}

function Parcels({ state, several }: { state: State; several: boolean }): ReactElement {
  const reducing = state.mode === "reduce";
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? state.lines : state.chosen;
  return (
    <FormSection
      title={<SectionTitle icon={ListChecks}>Parcelas vencidas</SectionTitle>}
      action={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-my-1.5"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? <X aria-hidden /> : <Plus aria-hidden />}
          {showAll ? "Só as escolhidas" : "Incluir outras"}
        </Button>
      }
    >
      <ul className={negotiation.parcels}>
        {visible.map((line) => {
          const on = state.chosen.includes(line);
          const id = `treat-${line.charge.id}`;
          return (
            <li key={line.charge.id} className={negotiation.parcel} data-checked={on || undefined}>
              <div>
                <div className={negotiation.parcelLine}>
                  <Checkbox
                    id={id}
                    name={id}
                    checked={on}
                    onCheckedChange={(next) => state.toggle(line.charge.id, next)}
                  />
                  <label htmlFor={id}>
                    <span>
                      {line.charge.label}{" "}
                      {several && <span className={styles.meta}>{shortStudent(line)}</span>}
                    </span>
                    <span className={styles.meta}>
                      <Due line={line} />
                    </span>
                  </label>
                  <ParcelAmount line={line} state={state} on={on} />
                </div>
                <Reveal open={on && reducing && charges(line) > 0}>
                  <div className={negotiation.reduce}>
                    <label htmlFor={`reduction-${line.charge.id}`} className={styles.label}>
                      Perdoar
                    </label>
                    <CurrencyInput
                      id={`reduction-${line.charge.id}`}
                      name={`reduction-${line.charge.id}`}
                      autoComplete="off"
                      size="sm"
                      placeholder="R$ 0,00"
                      className="font-numeric"
                      value={state.amounts[line.charge.id] ?? null}
                      invalid={state.tooMuch(line)}
                      onValueChange={(value) => state.setAmount(line.charge.id, value)}
                    />
                    <span className={cn(styles.meta, state.tooMuch(line) && "text-destructive")}>
                      {state.tooMuch(line) ? "no máximo" : "de"} {money(charges(line))}
                    </span>
                  </div>
                </Reveal>
              </div>
            </li>
          );
        })}
      </ul>
    </FormSection>
  );
}

function ParcelAmount({
  line,
  state,
  on,
}: {
  line: Line;
  state: State;
  on: boolean;
}): ReactElement {
  const cut = on && !state.tooMuch(line) ? state.reduction(line) : 0;
  return (
    <div className={negotiation.parcelAmount}>
      {cut > 0 && (
        <s className={cn(styles.meta, styles.enter, "font-numeric")}>{money(owed(line))}</s>
      )}
      <Money cents={owed(line) - cut} className={negotiation.parcelTotal} />
    </div>
  );
}

/** Three explicit answers, each with what the family ends up owing beside it. */
function ChargesChoice({ state }: { state: State }): ReactElement {
  const before = state.beforeCents;
  const options: { mode: Mode; title: string; note: string; result: number | null }[] = [
    { mode: "keep", title: "Manter encargos", note: "Nada é perdoado", result: before },
    {
      mode: "reduce",
      title: "Reduzir parte",
      note:
        state.mode === "reduce" && state.reducedCents > 0
          ? `Perdoa ${money(state.reducedCents)}`
          : "Você diz quanto em cada parcela",
      result: state.mode === "reduce" ? before - state.reducedCents : null,
    },
    {
      mode: "forgive",
      title: "Perdoar tudo",
      note: `Perdoa ${money(state.chargesCents)}`,
      result: before - state.chargesCents,
    },
  ];
  return (
    <fieldset className={negotiation.choice}>
      <legend>
        Encargos ainda não pagos: <Money cents={state.chargesCents} />
      </legend>
      <div className={negotiation.options}>
        {options.map((option) => (
          <label key={option.mode} data-checked={state.mode === option.mode || undefined}>
            <input
              type="radio"
              name="charges-mode"
              value={option.mode}
              checked={state.mode === option.mode}
              onChange={() => state.setMode(option.mode)}
            />
            <span className={negotiation.dot} aria-hidden />
            <span className={negotiation.optionText}>
              <span>{option.title}</span>
              <span className={styles.meta}>{option.note}</span>
            </span>
            {option.result !== null && (
              <span className={negotiation.optionResult}>
                <span className={styles.meta}>Fica</span> <Money cents={option.result} />
              </span>
            )}
          </label>
        ))}
      </div>
      {state.errors.action && (
        <p role="alert" className={cn(styles.enter, "text-caption text-destructive")}>
          {state.errors.action}
        </p>
      )}
    </fieldset>
  );
}

function NewDueDate({ state }: { state: State }): ReactElement {
  return (
    <FormSection
      title={<SectionTitle icon={CalendarClock}>Novo vencimento</SectionTitle>}
      description={
        state.withDate
          ? "Sem juros novos até essa data."
          : "As parcelas continuam com o vencimento atual."
      }
      action={
        !state.onlyDate && (
          <Switch
            name="extend"
            aria-label="Dar novo vencimento"
            checked={state.withDate}
            onCheckedChange={state.setExtend}
          />
        )
      }
    >
      <Reveal open={state.withDate}>
        <div className={styles.dateField}>
          <Field>
            <Label>Pagar até</Label>
            <Input
              name="until"
              autoComplete="off"
              inputMode="numeric"
              placeholder="dd/mm/aaaa"
              size="sm"
              className="font-numeric"
              value={state.until}
              invalid={Boolean(state.errors.until)}
              onChange={(event) => state.setUntil(event.target.value)}
            />
            {state.errors.until && <FieldError match>{state.errors.until}</FieldError>}
          </Field>
        </div>
      </Reveal>
    </FormSection>
  );
}

function Reason({ state }: { state: State }): ReactElement {
  return (
    <FormSection title={<SectionTitle icon={FileText}>Motivo do acordo</SectionTitle>}>
      <Field>
        <Label className="sr-only">Motivo do acordo</Label>
        <Textarea
          name="reason"
          autoComplete="off"
          rows={3}
          maxLength={2000}
          placeholder="Ex.: responsável pediu prazo até o próximo salário"
          value={state.reason}
          invalid={Boolean(state.errors.reason)}
          onChange={(event) => state.setReason(event.target.value)}
        />
        {state.errors.reason && <FieldError match>{state.errors.reason}</FieldError>}
      </Field>
    </FormSection>
  );
}

/** Replaces the separate review step: the same sentence, updated while the agreement is written. */
function Outcome({ state }: { state: State }): ReactElement {
  const after = state.beforeCents - state.reducedCents;
  return (
    <p className={cn(styles.totals, negotiation.outcome)} aria-live="polite">
      <span className={styles.meta}>
        {state.chosen.length === 1
          ? "A parcela fica em"
          : `${state.chosen.length} parcelas ficam em`}
      </span>{" "}
      <Money cents={after} className={negotiation.outcomeValue} />
      {state.validDate && (
        <span className={cn(styles.meta, styles.enter)}>para pagar até {state.validDate}</span>
      )}
      <StillMissing state={state} />
    </p>
  );
}

/** Why the agreement cannot be confirmed yet; on a phone the reason field is below the fold. */
function StillMissing({ state }: { state: State }): ReactElement | null {
  if (state.chosen.length === 0)
    return <span className={negotiation.missing}>Escolha ao menos uma parcela.</span>;
  if (!state.acts)
    return (
      <span key="acts" className={negotiation.missing}>
        Reduza encargos ou dê um novo vencimento.
      </span>
    );
  if (state.reason.trim().length >= MIN_REASON) return null;
  return (
    <span key="reason" className={negotiation.missing}>
      <Button
        type="button"
        size="inline"
        variant="link"
        onClick={() => document.querySelector<HTMLElement>(`#${FORM} [name="reason"]`)?.focus()}
      >
        Falta o motivo do acordo
      </Button>
    </span>
  );
}
