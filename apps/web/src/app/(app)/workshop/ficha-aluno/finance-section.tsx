"use client";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  BookPlus,
  CircleCheck,
  Ellipsis,
  FilePenLine,
  FileText,
  Handshake,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  DataTable,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  TableFilters,
} from "@lazuli/ui";
import type { InstallmentSituation } from "~/features/installments/column-policy";
import { INSTALLMENT_STATUSES, INSTALLMENT_STATUS_LABELS } from "~/features/installments/filters";
import { FinanceOverviewLoading } from "~/features/students/profile/finance-overview-loading";
import { BookGroups } from "./book-groups";
import { chargeColumns, type ChargeHandlers } from "./charge-columns";
import { chargesFor, openRows, type BookGroup, type Charge } from "./charges";
import { FinanceSummary } from "./finance-summary";
import { contractsFor, type Contract, type Scenario } from "./model";
import { FinanceHistoryDialog, ReceiptDialog } from "./receipt-dialog";
import { SellBookDialog, type Sale } from "./sell-book-dialog";
import styles from "./finance.module.css";

const PAGE_SIZE = 6;

function useCharges(scenario: Scenario): {
  tuition: Charge[];
  books: BookGroup[];
  attach: (target: Charge) => void;
  sell: (group: BookGroup) => void;
} {
  const [state, setState] = useState(() => chargesFor(scenario));
  return {
    ...state,
    attach: ({ id }) => {
      const mark = (rows: Charge[]): Charge[] =>
        rows.map((row) => (row.id === id ? { ...row, proof: true } : row));
      setState((now) => ({
        tuition: mark(now.tuition),
        books: now.books.map((group) => ({ ...group, rows: mark(group.rows) })),
      }));
    },
    sell: (group) =>
      setState((now) => ({
        ...now,
        books: [group, ...now.books.filter((item) => item.id !== group.id)],
      })),
  };
}

type Overlay =
  | { kind: "sale"; sale: Sale; fromMenu?: boolean }
  | { kind: "receipt"; id: string }
  | { kind: "history" }
  | null;

export function FinanceSection({
  scenario,
  focusBooks,
}: {
  scenario: Scenario;
  /** `?material=1`: the old dialog's links land on the books instead. */
  focusBooks: boolean;
}): ReactElement {
  const [situations, setSituations] = useState<InstallmentSituation[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [notice, setNotice] = useState("");
  const charges = useCharges(scenario);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => {
    const first = charges.books.find((group) => openRows(group.rows).length > 0);
    return new Set(focusBooks && first ? [first.id] : []);
  });
  const contracts = contractsFor(scenario);
  const all = [...charges.tuition, ...charges.books.flatMap((group) => group.rows)];
  const attach = (row: Charge): void => {
    charges.attach(row);
    setNotice("Comprovante anexado.");
  };
  const handlers: ChargeHandlers = {
    priorityId: openRows(all)[0]?.id,
    onReceive: () => setNotice("Receber abre o formulário de pagamento, fora deste protótipo."),
    onNegotiate: () => setNotice("Negociar abre o formulário de negociação, fora deste protótipo."),
    onAttach: attach,
    onReceipt: (row) => setOverlay({ kind: "receipt", id: row.id }),
  };
  const close = (): void => setOverlay(null);
  const matches = (row: Charge): boolean =>
    situations.length === 0 || situations.includes(row.status);
  const books = charges.books.filter(
    (group) => situations.length === 0 || group.rows.some((row) => matches(row)),
  );
  if (scenario === "carregando") return <FinanceLoading />;
  return (
    <div className={styles.section}>
      {contracts.length > 0 ? (
        <FinanceSummary
          rows={all}
          contracts={contracts}
          onHistory={() => setOverlay({ kind: "history" })}
        />
      ) : (
        <NoContract />
      )}
      <section className={styles.charges} aria-labelledby="charges-heading">
        <ChargesHeader
          contracts={contracts}
          empty={all.length === 0}
          filter={
            all.length > 0 && <SituationFilter selected={situations} onChange={setSituations} />
          }
          onSell={() => setOverlay({ kind: "sale", sale: {}, fromMenu: true })}
        />
        <BooksArea focus={focusBooks}>
          {books.length > 0 && (
            <BookGroups
              groups={books}
              {...{ situations, opened, handlers }}
              onToggle={(id) => setOpened((now) => toggled(now, id))}
              onCharge={(group) => setOverlay({ kind: "sale", sale: { name: group.name } })}
            />
          )}
        </BooksArea>
        {charges.tuition.length > 0 && (
          <TuitionTable
            rows={charges.tuition.filter((row) => matches(row))}
            {...{ situations, handlers }}
          />
        )}
      </section>
      <p role="status" className={styles.notice} key={notice}>
        {notice}
      </p>
      <SellBookDialog
        sale={overlay?.kind === "sale" ? overlay.sale : null}
        scenario={scenario}
        {...(overlay?.kind === "sale" && overlay.fromMenu && { finalFocus: actionsTrigger })}
        onClose={close}
        onSold={(group) => {
          charges.sell(group);
          setOpened((now) => new Set([...now, group.id]));
          setNotice(`Cobrança de ${group.name} criada.`);
          close();
        }}
      />
      <ReceiptDialog
        row={all.find((row) => overlay?.kind === "receipt" && row.id === overlay.id) ?? null}
        onClose={close}
        onAttach={attach}
      />
      <FinanceHistoryDialog open={overlay?.kind === "history"} onClose={close} />
    </div>
  );
}

/** The menu item that opened the sale is gone by then. */
function actionsTrigger(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#${ACTIONS_TRIGGER_ID}`);
}

function toggled(now: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(now);
  if (!next.delete(id)) next.add(id);
  return next;
}

function BooksArea({ focus, children }: { focus: boolean; children: ReactNode }): ReactElement {
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) area.current?.scrollIntoView({ block: "center" });
  }, [focus]);
  return (
    <div ref={area} data-highlight={focus || undefined} className={styles.booksArea}>
      {children}
    </div>
  );
}

function TuitionTable({
  rows,
  situations,
  handlers,
}: {
  rows: Charge[];
  situations: InstallmentSituation[];
  handlers: ChargeHandlers;
}): ReactElement {
  const [requested, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(requested, pages);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <DataTable
      label="Mensalidades do aluno"
      columns={chargeColumns(handlers, { situations })}
      state={shown.length > 0 ? { kind: "data", rows: shown } : { kind: "noResults" }}
      onRetry={() => undefined}
      errorTitle="Não foi possível carregar as cobranças"
      empty={{ title: "Nenhuma mensalidade", description: "As mensalidades aparecem aqui." }}
      pagination={{
        page,
        pageSize: PAGE_SIZE,
        pageCount: pages,
        totalItems: rows.length,
        onPageChange: setPage,
      }}
    />
  );
}

function ChargesHeader({
  contracts,
  empty,
  filter,
  onSell,
}: {
  contracts: Contract[];
  empty: boolean;
  filter: ReactNode;
  onSell: () => void;
}): ReactElement {
  return (
    <div className={styles.chargesHeader}>
      <div>
        <h2 id="charges-heading">Cobranças</h2>
        <p>{empty ? "Nenhuma cobrança ainda." : "Livros agrupados e, abaixo, as mensalidades."}</p>
      </div>
      <div className={styles.chargesTools}>
        <FinanceActions {...{ contracts, onSell }} />
        {filter}
      </div>
    </div>
  );
}

function SituationFilter({
  selected,
  onChange,
}: {
  selected: InstallmentSituation[];
  onChange: (next: InstallmentSituation[]) => void;
}): ReactElement {
  return (
    <TableFilters
      fields={[
        {
          id: "situations",
          label: "Situação",
          kind: "options",
          icon: CircleCheck,
          promoted: true,
          options: INSTALLMENT_STATUSES.map((id) => ({ id, label: INSTALLMENT_STATUS_LABELS[id] })),
          selected,
          onChange: (values) =>
            onChange(INSTALLMENT_STATUSES.filter((status) => values.includes(status))),
          onClear: () => onChange([]),
        },
      ]}
      onClearAll={() => onChange([])}
    />
  );
}

const ACTIONS_TRIGGER_ID = "student-charge-actions";

/** Without a contract only the sale is left; it stays in the menu so it is always found here. */
function FinanceActions({
  contracts,
  onSell,
}: {
  contracts: Contract[];
  onSell: () => void;
}): ReactElement {
  const actions: { key: string; label: string; icon: LucideIcon; onSelect?: () => void }[] = [
    { key: "sell", label: "Vender livro", icon: BookPlus, onSelect: onSell },
    ...(contracts.length > 0 ? contractActions(contracts) : []),
  ];
  return (
    <Popover>
      <PopoverTrigger id={ACTIONS_TRIGGER_ID} render={<Button variant="secondary" size="sm" />}>
        <Ellipsis aria-hidden="true" /> Outras ações
      </PopoverTrigger>
      <PopoverContent align="end" size="menu">
        <div className={styles.menu}>
          {actions.map(({ key, label, icon: Icon, onSelect }) => (
            <PopoverClose
              key={key}
              className={`${styles.menuItem} hover:bg-accent`}
              onClick={onSelect}
            >
              <Icon aria-hidden="true" /> {label}
            </PopoverClose>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function contractActions(
  contracts: Contract[],
): { key: string; label: string; icon: LucideIcon }[] {
  return [
    { key: "negotiate", label: "Negociar parcelas", icon: Handshake },
    { key: "reverse", label: "Cancelar / estornar recebimento", icon: RotateCcw },
    ...contracts.map((contract) => ({
      key: contract.id,
      label:
        contracts.length > 1
          ? `Renegociar / rescindir · ${contract.shortLabel}`
          : "Renegociar / rescindir",
      icon: FilePenLine,
    })),
  ];
}

function FinanceLoading(): ReactElement {
  return (
    <div className={styles.section}>
      <FinanceOverviewLoading />
      <div className={styles.chargesHeader}>
        <div>
          <h2>Cobranças</h2>
          <p>Livros agrupados e, abaixo, as mensalidades.</p>
        </div>
      </div>
      <DataTable
        label="Cobranças do aluno"
        columns={chargeColumns(
          {
            priorityId: undefined,
            onReceive: () => undefined,
            onNegotiate: () => undefined,
            onAttach: () => undefined,
            onReceipt: () => undefined,
          },
          { situations: [] },
        )}
        state={{ kind: "loading" }}
        onRetry={() => undefined}
        errorTitle=""
        empty={{ title: "", description: "" }}
      />
    </div>
  );
}

function NoContract(): ReactElement {
  return (
    <section className={styles.noContract}>
      <FileText aria-hidden="true" strokeWidth={1.5} />
      <div>
        <h2>Sem contrato vigente</h2>
        <p>
          As mensalidades começam com o contrato. Para vender um livro antes dele, use Outras ações.
        </p>
      </div>
      <Button size="sm">Criar contrato</Button>
    </section>
  );
}
