"use client";
import { useRef, useState, type ReactElement } from "react";
import { Plus, Search, Split, Trash2, X } from "lucide-react";
import { Button, cn, Input } from "@lazuli/ui";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { overdue, quoteLine, TODAY, type Line } from "./model";
import { CardTerms } from "./card-terms";
import {
  AmountEffect,
  AmountInput,
  Calculation,
  Composition,
  DetailToggle,
  dueText,
  onCard,
  Money,
  ReceiptExtras,
  Reveal,
  shortStudent,
} from "./parts";
import type { Receipt, ReceiveState } from "./use-receive";
import styles from "./recebimentos.module.css";

export function Due({ line, short = false }: { line: Line; short?: boolean }): ReactElement {
  const { date, late } = dueText(line);
  const verb = overdue(line.charge) ? "venceu" : "vence";
  return (
    <span className="font-numeric">
      {short ? date : `${verb} ${date}`}
      {late && <span className={styles.late}> · {late}</span>}
    </span>
  );
}

/** One charge: the whole dialog is about it, so the amount is the largest thing on screen. */
export function SingleCharge({ line, state }: { line: Line; state: ReceiveState }): ReactElement {
  const [open, setOpen] = useState(false);
  const { quote, details, charge } = line;
  // With no interest, discount or earlier receipt the field already says everything.
  const explained =
    details.periods.length > 0 || quote.discountCents > 0 || (charge.payments ?? []).length > 0;
  return (
    <section className={styles.single} aria-label={line.charge.label}>
      <div className={styles.singleTop}>
        <div className="min-w-0">
          <p className={styles.singleName}>{line.charge.student}</p>
          <p className={styles.meta}>
            {line.charge.label} · <Due line={line} />
          </p>
        </div>
        <div className={styles.singleAmount}>
          <AmountInput line={line} state={state} hero />
          <span className={styles.effect} aria-live="polite">
            <AmountEffect line={line} />
          </span>
        </div>
      </div>
      {explained && (
        <div className={cn(styles.singleCalc, styles.enter)}>
          <p className={styles.meta}>
            <Composition line={line} />
          </p>
          <DetailToggle open={open} onToggle={() => setOpen(!open)} label="Ver cálculo">
            {open ? "Ocultar cálculo" : "Ver cálculo"}
          </DetailToggle>
        </div>
      )}
      <Reveal open={explained && open}>
        <Calculation line={line} />
      </Reveal>
    </section>
  );
}

/** Several charges: one line each; the detail opens inside the line. */
export function ChargeRow({
  line,
  state,
  siblings,
}: {
  line: Line;
  state: ReceiveState;
  siblings: number;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { charge, quote } = line;
  const separated = Boolean(state.draft.split[charge.id]);
  return (
    <li
      className={styles.row}
      data-leaving={state.draft.leaving.includes(charge.id) || undefined}
      data-open={open || undefined}
    >
      <div>
        <div className={styles.rowLine}>
          <p className={styles.rowName}>
            <span>{charge.label}</span>
            <span className={styles.meta} title={charge.student}>
              {charge.student.split(" ", 1)[0]}
            </span>
          </p>
          <p className={cn(styles.meta, styles.rowDue)}>
            <Due line={line} short />
          </p>
          <p className={cn(styles.meta, styles.rowExtra)} aria-live="polite">
            <RowExtra line={line} />
          </p>
          <div className={styles.rowAmount}>
            <AmountInput line={line} state={state} />
          </div>
          <DetailToggle
            open={open}
            onToggle={() => setOpen(!open)}
            label={`Detalhes de ${charge.label}, ${charge.student}`}
          />
        </div>
        <Reveal open={open}>
          <div className={styles.rowDetail}>
            <Calculation line={line} />
            <div className={styles.rowActions}>
              {(siblings > 1 || separated) && (
                <Button
                  type="button"
                  size="inline"
                  variant="text"
                  className="text-foreground"
                  onClick={() => state.separate(charge.id)}
                >
                  <Split aria-hidden />
                  {separated ? "Juntar ao mesmo recebimento" : "Foi pago separado"}
                </Button>
              )}
              <Button
                type="button"
                size="inline"
                variant="text"
                className="text-foreground"
                onClick={() => state.drop(charge.id)}
              >
                <Trash2 aria-hidden /> Tirar da lista
              </Button>
            </div>
          </div>
        </Reveal>
        <span className="sr-only">{money(quote.balanceCents)} em aberto</span>
      </div>
    </li>
  );
}

/** The one fact that explains a row's amount: what is missing, the interest or the discount. */
function RowExtra({ line }: { line: Line }): ReactElement | null {
  const { quote, invalid } = line;
  if (invalid || quote.remainingCents > 0) return <AmountEffect line={line} />;
  if (quote.newInterestCents > 0)
    return (
      <>
        <Money cents={quote.newInterestCents} sign="+ " /> juros
      </>
    );
  if (quote.discountCents > 0)
    return (
      <span className="text-success">
        <Money cents={quote.discountCents} sign="− " /> no prazo
      </span>
    );
  return null;
}

/** Payer headings only appear when the money came from more than one person. */
export function ChargeList({ state }: { state: ReceiveState }): ReactElement {
  const several = state.receipts.length > 1;
  return (
    <div className={styles.list}>
      {state.receipts.map((receipt) => (
        <section key={receipt.id} aria-label={receipt.payer} className={styles.group}>
          {several && <GroupHeading receipt={receipt} state={state} />}
          <ul>
            {receipt.lines.map((line) => (
              <ChargeRow
                key={line.charge.id}
                line={line}
                state={state}
                siblings={receipt.lines.length}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function GroupHeading({ receipt, state }: { receipt: Receipt; state: ReceiveState }): ReactElement {
  return (
    <div className={styles.groupHeading}>
      <h3>{receipt.payer}</h3>
      <ReceiptExtras receipt={receipt} state={state} compact />
      <Money cents={receipt.chargedCents} className={styles.groupTotal} />
      <div className={styles.groupCard}>
        <Reveal open={onCard(state)}>
          <CardTerms receipt={receipt} state={state} />
        </Reveal>
      </div>
    </div>
  );
}

const OPEN_MS = 300;

export function AddCharge({
  state,
  startOpen = false,
}: {
  state: ReceiveState;
  startOpen?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(startOpen);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = (): void => {
    setOpen(!open);
    if (open) return;
    // After the panel has its height, so a long list scrolls to the whole of it.
    globalThis.setTimeout(() => {
      panel.current?.querySelector("input")?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, OPEN_MS);
  };
  return (
    <>
      <Button
        type="button"
        size="inline"
        variant="text"
        aria-expanded={open}
        className="text-foreground"
        onClick={toggle}
      >
        {open ? <X aria-hidden /> : <Plus aria-hidden />}
        {open ? "Fechar busca" : "Adicionar cobrança"}
      </Button>
      <div ref={panel} className={styles.addPanel}>
        <Reveal open={open}>
          <ChargeSearch state={state} />
        </Reveal>
      </div>
    </>
  );
}

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

/** Starts with what the same payers still owe; typing searches everyone. */
export function ChargeSearch({ state }: { state: ReceiveState }): ReactElement {
  const [search, setSearch] = useState("");
  const payers = new Set(state.receipts.map((receipt) => receipt.payer));
  const found = state.available
    .filter((charge) =>
      search.trim()
        ? plain(`${charge.payer} ${charge.student} ${charge.label}`).includes(plain(search.trim()))
        : payers.size === 0 || payers.has(charge.payer),
    )
    .toSorted((left, right) => left.dueDate.localeCompare(right.dueDate));
  return (
    <div className={styles.search}>
      <div className={styles.searchField}>
        <Search aria-hidden />
        <Input
          name="search"
          autoComplete="off"
          size="sm"
          className="pl-9"
          aria-label="Buscar por responsável ou aluno"
          placeholder="Nome do responsável ou aluno"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </div>
      <ul className={styles.results}>
        {found.length === 0 && <li className={styles.meta}>Nenhuma cobrança em aberto.</li>}
        {found.map((charge) => {
          const line = quoteLine(charge, { date: TODAY, amount: undefined });
          return (
            <li key={charge.id}>
              <button type="button" onClick={() => state.add(charge)}>
                <Plus aria-hidden />
                <span className={styles.resultName}>
                  {charge.label} <span className={styles.meta}>{shortStudent(line)}</span>
                </span>
                <span className={cn(styles.meta, "font-numeric")}>
                  {formatDateOnlyBR(charge.dueDate)}
                </span>
                <span className="font-numeric">{money(line.quote.settlementCents)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
