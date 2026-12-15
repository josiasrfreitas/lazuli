"use client";

import { Button } from "@lazuli/ui/components/button";
import { CurrencyInput } from "@lazuli/ui/components/currency-input";
import { Input } from "@lazuli/ui/components/input";
import { BookOpen, ChevronDown, ChevronsUpDown, Plus, Trash2, UnfoldVertical } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";

import { maskDateBR } from "~/lib/masks";

import { BookPicker } from "./book-picker";
import styles from "./books-section.module.css";
import { Pick, Value } from "./fields";
import { METHODS, newBook, stageOf } from "./fixtures";
import {
  bookTotal,
  customSplit,
  money,
  splitBook,
  withAmount,
  type Book,
  type Installment,
} from "./model";
import { MoreBelow, useMoreBelow } from "./more-below";
import motion from "./motion.module.css";
import type { SectionProps } from "./use-draft";

const MAX_INSTALLMENTS = 24;
/** From here on the installments read down two columns. */
const LONG_PLAN = 4;

const digits = (raw: string): string => raw.replaceAll(/\D/gu, "").slice(0, 2);
const MONTH = "/".length + 2;

/** "15/01/2027 a 15/03/2027" without repeating the year when it is the same. */
function period(lines: readonly Installment[]): string {
  const first = lines[0]?.due ?? "";
  const last = lines.at(-1)?.due ?? "";
  if (lines.length < 2) return `Vence ${first}`;
  const sameYear = first.slice(-4) === last.slice(-4);
  return `${sameYear ? first.slice(0, 2 + MONTH) : first} a ${last}`;
}

function amounts(book: Book): string {
  const { lines } = book;
  if (bookTotal(book) === 0) return "Sem cobrança";
  if (lines.length === 1) {
    const method = METHODS.find(({ id }) => id === lines[0]?.method);
    return method && method.id !== "later" ? method.label : "Forma no pagamento";
  }
  return customSplit(book)
    ? `${lines.length} de valores diferentes`
    : `${lines.length} de ${money(lines[0]?.cents ?? 0)}`;
}

function InstallmentRow({
  book,
  index,
  onChange,
}: {
  book: Book;
  index: number;
  onChange: (lines: Installment[]) => void;
}): ReactElement | null {
  const line = book.lines[index];
  if (!line) return null;
  const name = `${index + 1}ª parcela`;
  const closes = index === book.lines.length - 1;
  const patch = (next: Partial<Installment>): void =>
    onChange(book.lines.map((item, at) => (at === index ? { ...item, ...next } : item)));
  return (
    <li>
      <span aria-hidden="true">{index + 1}ª</span>
      <Input
        aria-label={`Vencimento da ${name}`}
        autoComplete="off"
        inputMode="numeric"
        name="book-due"
        onChange={(event) => patch({ due: maskDateBR(event.target.value) })}
        placeholder="dd/mm/aaaa"
        size="sm"
        value={line.due}
      />
      {closes ? (
        <output aria-label={`Valor da ${name}`} title="Fecha o valor do livro">
          <Value>{money(line.cents)}</Value>
          {book.lines.length > 1 ? <small>fecha o total</small> : null}
        </output>
      ) : (
        <CurrencyInput
          aria-label={`Valor da ${name}`}
          name="book-installment"
          onValueChange={(cents) => onChange(withAmount(book, index, cents ?? 0))}
          placeholder="R$ 0,00"
          size="sm"
          value={line.cents}
        />
      )}
      <Pick
        label={`Forma de pagamento da ${name}`}
        onChange={(method) => patch({ method })}
        options={METHODS}
        size="sm"
        value={line.method as (typeof METHODS)[number]["id"]}
      />
    </li>
  );
}

function Installments({
  book,
  onChange,
}: {
  book: Book;
  onChange: (lines: Installment[]) => void;
}): ReactElement {
  if (bookTotal(book) === 0)
    return <p className={styles.quiet}>Bolsa integral: este livro não gera cobrança.</p>;
  return (
    <>
      <ol data-long={book.lines.length > LONG_PLAN || undefined}>
        {book.lines.map((_line, index) => (
          <InstallmentRow book={book} index={index} key={index} onChange={onChange} />
        ))}
      </ol>
      {customSplit(book) ? (
        <Button
          className={motion.enter}
          onClick={() => onChange(splitBook(book, book.lines.length, ""))}
          size="sm"
          variant="ghost"
        >
          Dividir igualmente
        </Button>
      ) : null}
    </>
  );
}

type BookRowProps = {
  book: Book;
  issue: string | undefined;
  taken: readonly string[];
  suggested: string | null;
  open: boolean;
  onToggle: () => void;
  onChange: (book: Book) => void;
  onRemove: () => void;
};

function Cell({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className={styles.cell}>
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

function BookRow(props: BookRowProps): ReactElement {
  const { book, issue, open, onToggle, onChange } = props;
  const plan = useId();
  const stage = stageOf(book.stageId);
  const name = stage?.label ?? "livro";
  const resplit = (next: Book, count = book.lines.length): void =>
    onChange({ ...next, lines: splitBook(next, count, book.lines[0]?.due ?? "") });
  return (
    <li className={`${styles.book} ${motion.enter}`} data-open={open || undefined}>
      <div className={styles.line}>
        <Cell label="Livro">
          <BookPicker
            label={`Trocar ${name}`}
            onPick={(stageId) =>
              resplit({ ...book, stageId, priceCents: stageOf(stageId)?.priceCents ?? 0 })
            }
            selected={book.stageId}
            suggested={props.suggested}
            taken={props.taken}
            trigger={
              <button className={styles.name} type="button">
                <strong title={name}>
                  <Value>{name}</Value>
                </strong>
                <ChevronsUpDown aria-hidden="true" className="size-4" />
              </button>
            }
          />
        </Cell>
        <Cell label="Valor">
          <CurrencyInput
            aria-label={`Valor de ${name}`}
            name="book-price"
            onValueChange={(cents) => resplit({ ...book, priceCents: cents ?? 0 })}
            placeholder="R$ 0,00"
            value={book.priceCents}
          />
        </Cell>
        <Cell label="Bolsa">
          <div className={styles.suffix}>
            <Input
              aria-label={`Bolsa de ${name}, em porcentagem`}
              autoComplete="off"
              inputMode="numeric"
              name="book-scholarship"
              onChange={(event) =>
                resplit({ ...book, scholarshipPct: percent(event.target.value) })
              }
              placeholder="0"
              value={book.scholarshipPct}
            />
            <span aria-hidden="true">%</span>
          </div>
        </Cell>
        <Cell label="Parcelas">
          <Input
            aria-label={`Parcelas de ${name}`}
            autoComplete="off"
            inputMode="numeric"
            name="book-count"
            onChange={(event) => {
              const count = Number(digits(event.target.value));
              if (count > 0) resplit(book, Math.min(count, MAX_INSTALLMENTS));
            }}
            onFocus={(event) => event.target.select()}
            placeholder="1"
            value={String(book.lines.length)}
          />
        </Cell>
        <Cell label="Vencimentos">
          <button
            aria-controls={plan}
            aria-expanded={open}
            aria-label={`Vencimentos de ${name}: ${period(book.lines)}`}
            className={styles.summary}
            data-invalid={Boolean(issue) || undefined}
            onClick={onToggle}
            type="button"
          >
            <span>
              <strong>
                <Value>{period(book.lines)}</Value>
              </strong>
              <small>
                <Value>{amounts(book)}</Value>
              </small>
            </span>
            <ChevronDown aria-hidden="true" className="size-4" />
          </button>
        </Cell>
        <Button
          aria-label={`Remover ${name}`}
          className={styles.remove}
          onClick={props.onRemove}
          size="icon-sm"
          variant="ghost"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      {issue ? (
        <p className={`${styles.issue} ${motion.enter}`} role="alert">
          {issue}
        </p>
      ) : null}
      <div className={motion.expand} data-open={open} id={plan}>
        <div>
          <div className={styles.plan}>
            <Installments book={book} onChange={(lines) => onChange({ ...book, lines })} />
          </div>
        </div>
      </div>
    </li>
  );
}

const FULL = 100;
const percent = (raw: string): string => {
  const value = raw.replaceAll(/\D/gu, "").slice(0, 3);
  return Number(value) > FULL ? String(FULL) : value;
};

function NoBooks({ stage }: { stage: ReturnType<typeof stageOf> }): ReactElement {
  return (
    <div className={`${styles.empty} ${motion.enter}`}>
      <BookOpen aria-hidden="true" className="size-5" />
      <p>
        <strong>Nenhum livro neste contrato.</strong>{" "}
        {stage
          ? `O estágio escolhido usa o ${stage.label}. Se o aluno já tem o livro, siga sem adicionar.`
          : "Adicione agora ou deixe para quando o estágio for definido."}
      </p>
    </div>
  );
}

/** Material, the last part of the contract: one line per book, and only this list scrolls. */
export function BooksSection({
  draft,
  change,
  error,
  onRoom,
  onUndoRoom,
}: SectionProps & {
  /** Folds the groups above; absent when they already are. */
  onRoom: (() => void) | undefined;
  onUndoRoom: (() => void) | undefined;
}): ReactElement {
  const added = useRef(0);
  const [open, setOpen] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const { books, stageId } = draft;
  const more = useMoreBelow(books.length);
  const taken = books.flatMap((book) => book.stageId ?? []);
  const broken = books.find((book) => error(`lines.${book.id}`))?.id ?? null;
  const shown = open ?? broken;

  /* The line someone just added or opened comes into sight. */
  const { ref } = more;
  useEffect(() => {
    const id = arrived ?? shown;
    const at = books.findIndex((book) => book.id === id);
    const frame = window.setTimeout(
      () => ref.current?.children[at]?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      300,
    );
    return () => window.clearTimeout(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the line changes
  }, [arrived, shown]);

  const add = (next: string): void => {
    added.current += 1;
    const id = `novo-${added.current}`;
    change((current) => ({
      books: [...current.books, newBook(next, { firstDue: current.term.firstDue, id })],
    }));
    setArrived(id);
  };
  return (
    <fieldset aria-label="Material" className={styles.section}>
      <div className={styles.head}>
        <p>
          Material
          {books.length > 1 ? (
            <small>
              <Value>{`${books.length} livros`}</Value>
            </small>
          ) : null}
        </p>
        {onUndoRoom ? (
          <Button
            className={`ml-auto ${motion.enter}`}
            onClick={onUndoRoom}
            size="sm"
            variant="ghost"
          >
            <UnfoldVertical aria-hidden="true" />
            Reabrir seções
          </Button>
        ) : null}
        <BookPicker
          label="Adicionar livro"
          onPick={add}
          suggested={stageId}
          taken={taken}
          trigger={
            <Button size="sm" variant="secondary">
              <Plus aria-hidden="true" />
              Adicionar livro
            </Button>
          }
        />
      </div>
      {books.length === 0 ? (
        <NoBooks stage={stageOf(stageId)} />
      ) : (
        <div className={styles.table}>
          <div aria-hidden="true" className={styles.columns}>
            <span>Livro</span>
            <span>Valor</span>
            <span>Bolsa</span>
            <span>Parcelas</span>
            <span>Vencimentos</span>
          </div>
          <div className={styles.scroll}>
            <ul className={`${styles.books} scrollbar-subtle`} ref={ref}>
              {books.map((book) => (
                <BookRow
                  book={book}
                  issue={error(`lines.${book.id}`)}
                  key={book.id}
                  onChange={(next) =>
                    change((current) => ({
                      books: current.books.map((item) => (item.id === book.id ? next : item)),
                    }))
                  }
                  onRemove={() =>
                    change((current) => ({
                      books: current.books.filter((item) => item.id !== book.id),
                    }))
                  }
                  onToggle={() => setOpen(shown === book.id ? "" : book.id)}
                  open={shown === book.id}
                  suggested={stageId}
                  taken={taken}
                />
              ))}
            </ul>
            <MoreBelow more={more} noun={["livro", "livros"]} onRoom={onRoom} />
          </div>
        </div>
      )}
    </fieldset>
  );
}
