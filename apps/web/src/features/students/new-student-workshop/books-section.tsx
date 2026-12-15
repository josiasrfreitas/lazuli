"use client";

import { Button } from "@lazuli/ui/components/button";
import { CurrencyInput } from "@lazuli/ui/components/currency-input";
import { Input } from "@lazuli/ui/components/input";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { useRef, type ReactElement, type ReactNode } from "react";

import { maskDateBR } from "~/lib/masks";

import { Pick, Section } from "./fields";
import { METHODS, newBook, STAGES, stageOf } from "./fixtures";
import styles from "./form.module.css";
import { splitBook, type Book, type Installment } from "./model";
import motion from "./motion.module.css";
import type { SectionProps } from "./use-draft";

const MAX_INSTALLMENTS = 12;

const digits = (raw: string): string => raw.replaceAll(/\D/gu, "").slice(0, 2);

type BookRowProps = {
  book: Book;
  error: SectionProps["error"];
  onChange: (book: Book) => void;
  onRemove: () => void;
};

function Cell({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string | undefined;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={`min-w-0 ${className}`}>
      <span aria-hidden="true" className={styles.cellLabel}>
        {label}
      </span>
      {children}
    </div>
  );
}

function DueInput({
  line,
  label,
  onChange,
  size,
}: {
  line: Installment;
  label: string;
  onChange: (line: Installment) => void;
  size: "sm" | "md";
}): ReactElement {
  return (
    <Input
      aria-label={label}
      autoComplete="off"
      inputMode="numeric"
      name="book-due"
      onChange={(event) => onChange({ ...line, due: maskDateBR(event.target.value) })}
      placeholder="dd/mm/aaaa"
      size={size}
      value={line.due}
    />
  );
}

function InstallmentRow({
  line,
  index,
  onChange,
}: {
  line: Installment;
  index: number;
  onChange: (line: Installment) => void;
}): ReactElement {
  const name = `${index + 1}ª parcela`;
  return (
    <div className={`${styles.lineRow} ${motion.enter}`}>
      <span className={styles.lineName}>{index + 1}ª</span>
      <div className={styles.lineAmount}>
        <CurrencyInput
          aria-label={`Valor da ${name}`}
          name="book-installment"
          onValueChange={(cents) => onChange({ ...line, cents: cents ?? 0 })}
          placeholder="R$ 0,00"
          size="sm"
          value={line.cents}
        />
      </div>
      <div className={styles.lineDue}>
        <DueInput label={`Vencimento da ${name}`} line={line} onChange={onChange} size="sm" />
      </div>
      <div className={styles.lineMethod}>
        <Pick
          label={`Forma de pagamento da ${name}`}
          onChange={(method) => onChange({ ...line, method })}
          options={METHODS}
          size="sm"
          value={line.method as (typeof METHODS)[number]["id"]}
        />
      </div>
    </div>
  );
}

function BookFields({ book, error, onChange, onRemove }: BookRowProps): ReactElement {
  const first = book.lines[0];
  const single = book.lines.length === 1 && first;
  const name = stageOf(book.stageId)?.label ?? "livro";
  const resplit = (next: Book, count = book.lines.length): void =>
    onChange({ ...next, lines: splitBook(next, count, first?.due ?? "15/01/2027") });
  const setFirst = (line: Installment): void => onChange({ ...book, lines: [line] });
  return (
    <div className={styles.bookRow}>
      <Cell className={styles.cellBook} label="Livro">
        <Pick
          invalid={Boolean(error(`book.${book.id}`))}
          label="Livro"
          onChange={(stageId) =>
            resplit({ ...book, stageId, priceCents: stageOf(stageId)?.priceCents ?? 0 })
          }
          options={STAGES}
          placeholder="Escolha o livro"
          value={book.stageId}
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
            onChange={(event) => resplit({ ...book, scholarshipPct: digits(event.target.value) })}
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
      {single ? (
        <>
          <Cell label="Vencimento">
            <DueInput label={`Vencimento de ${name}`} line={first} onChange={setFirst} size="md" />
          </Cell>
          <Cell className={styles.cellMethod} label="Forma de pagamento">
            <Pick
              label={`Forma de pagamento de ${name}`}
              onChange={(method) => setFirst({ ...first, method })}
              options={METHODS}
              value={first.method as (typeof METHODS)[number]["id"]}
            />
          </Cell>
        </>
      ) : null}
      <div className={styles.cellRemove}>
        <Button aria-label={`Remover ${name}`} onClick={onRemove} size="icon-sm" variant="ghost">
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function BookRow(props: BookRowProps): ReactElement {
  const { book, error, onChange } = props;
  const gap = error(`lines.${book.id}`);
  const unnamed = error(`book.${book.id}`);
  return (
    <div className={`${styles.book} ${motion.enter}`}>
      <BookFields {...props} />
      {unnamed ? <p className={styles.gap}>{unnamed}</p> : null}
      {book.lines.length > 1
        ? book.lines.map((line, index) => (
            <InstallmentRow
              index={index}
              key={index}
              line={line}
              onChange={(next) =>
                onChange({
                  ...book,
                  lines: book.lines.map((item, position) => (position === index ? next : item)),
                })
              }
            />
          ))
        : null}
      {gap ? (
        <div className={`${styles.lineRow} ${motion.enter}`}>
          <p className={`${styles.gap} ${styles.s12}`} role="alert">
            {gap}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function NoBooks({
  draft,
  onAdd,
}: DraftOnly & { onAdd: (stageId: string | null) => void }): ReactElement {
  const stage = stageOf(draft.stageId);
  return (
    <div className={`${styles.notice} ${motion.enter}`}>
      <BookOpen aria-hidden="true" className="size-5" />
      <div>
        <strong>Nenhum livro neste contrato</strong>
        <p>
          {stage
            ? `O estágio escolhido usa o ${stage.label}. Se o aluno já tem o livro, siga sem adicionar.`
            : "O estágio ainda não foi definido. Adicione o livro agora, sem alterar o estágio, ou deixe para depois."}
        </p>
      </div>
      <Button onClick={() => onAdd(stage?.id ?? null)} size="sm" variant="secondary">
        <Plus aria-hidden="true" />
        {stage ? `Adicionar ${stage.label}` : "Escolher um livro"}
      </Button>
    </div>
  );
}

type DraftOnly = { draft: SectionProps["draft"] };

export function BooksSection({ draft, change, error }: SectionProps): ReactElement {
  const added = useRef(0);
  const add = (stageId: string | null): void => {
    added.current += 1;
    const book = newBook(stageId, { firstDue: draft.term.firstDue, id: `novo-${added.current}` });
    change(({ books }) => ({ books: [...books, book] }));
  };
  const nextStage = STAGES.find((stage) => !draft.books.some((book) => book.stageId === stage.id));
  return (
    <Section
      action={
        draft.books.length > 0 ? (
          <Button onClick={() => add(nextStage?.id ?? null)} size="sm" variant="secondary">
            <Plus aria-hidden="true" />
            Adicionar livro
          </Button>
        ) : null
      }
      title="Livros"
    >
      {draft.books.length === 0 ? (
        <NoBooks draft={draft} onAdd={add} />
      ) : (
        <div className={styles.books}>
          <div aria-hidden="true" className={styles.bookHead}>
            <span>Livro</span>
            <span>Valor</span>
            <span>Bolsa</span>
            <span>Parcelas</span>
            <span>Vencimento</span>
            <span>Forma de pagamento</span>
          </div>
          {draft.books.map((book) => (
            <BookRow
              book={book}
              error={error}
              key={book.id}
              onChange={(next) =>
                change(({ books }) => ({
                  books: books.map((item) => (item.id === book.id ? next : item)),
                }))
              }
              onRemove={() =>
                change(({ books }) => ({ books: books.filter((item) => item.id !== book.id) }))
              }
            />
          ))}
        </div>
      )}
    </Section>
  );
}
