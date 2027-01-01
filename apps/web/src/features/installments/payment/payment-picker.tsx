"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useRef, useState, type ReactElement } from "react";
import { Plus, Search, Trash2, X } from "lucide-react";
import { Button, cn, Input } from "@lazuli/ui";
import { MAX_PAYMENT_INSTALLMENTS, type FinanceInstallmentRow } from "@lazuli/validators";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { isSignedOut, SessionExpired } from "~/features/shared/session-expired";
import { usePaymentSearch, type PaymentFormState } from "./logic";
import { positionedChargeLabel, studentNames } from "./payment-lines";
import { PlainButton, Reveal } from "./payment-parts";
import styles from "./payment.module.css";

const OPEN_MS = 300;

/** Starts open when nothing was chosen yet: finding the charge is then the first thing to do. */
export function PaymentPicker({
  state,
  onRemoveOnly,
}: {
  state: PaymentFormState;
  /** With a single charge there is no row to open, so taking it off is offered here. */
  onRemoveOnly: (() => void) | undefined;
}): ReactElement {
  const [open, setOpen] = useState(state.draft.items.length === 0);
  const searchId = useId();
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
    <div className={styles.addLine}>
      <div className={styles.addButtons}>
        <PlainButton aria-controls={searchId} aria-expanded={open} onClick={toggle}>
          {open ? <X aria-hidden /> : <Plus aria-hidden />}
          {open ? copyPt.closeSearch : copyPt.addCharge}
        </PlainButton>
        {onRemoveOnly && (
          <PlainButton onClick={onRemoveOnly}>
            <Trash2 aria-hidden /> {copyPt.payTakeOffList}
          </PlainButton>
        )}
      </div>
      <div ref={panel} id={searchId} className={styles.addPanel}>
        <Reveal open={open}>
          <ChargeSearch state={state} enabled={open} />
        </Reveal>
      </div>
    </div>
  );
}

/** Starts with what the same payer still owes; typing searches everyone. */
function ChargeSearch({
  state,
  enabled,
}: {
  state: PaymentFormState;
  enabled: boolean;
}): ReactElement {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const field = useRef<HTMLDivElement>(null);
  const payers = new Map(state.draft.items.map(({ row }) => [row.payer.id, row.payer.name]));
  const [payer] = payers.values();
  const suggested = payers.size === 1 && payer ? payer : "";
  const query = usePaymentSearch({ search: search.trim() || suggested, page, enabled });
  const { data } = query;
  return (
    <div className={styles.search}>
      <FullNotice state={state} />
      <div ref={field} className={styles.searchField}>
        <Search aria-hidden />
        <Input
          name="search"
          autoComplete="off"
          size="sm"
          className="pl-9"
          aria-label={copyPt.paySearchPlaceholder}
          placeholder={copyPt.paySearchPlaceholder}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </div>
      {query.isError && (
        <SearchFailure
          error={query.error}
          onRetry={() => {
            // The pressed button goes away with the notice.
            field.current?.querySelector("input")?.focus();
            void query.refetch();
          }}
        />
      )}
      {!query.isError && (
        <SearchResults
          rows={data && "rows" in data ? data.rows : null}
          state={state}
          payers={payers}
          fetching={query.isFetching}
          typed={search.trim() !== ""}
        />
      )}
      <SearchPagination page={page} pages={data?.pageCount ?? 1} setPage={setPage} />
    </div>
  );
}

/** One registration takes no more charges. */
const isFull = (state: PaymentFormState): boolean =>
  state.draft.items.length >= MAX_PAYMENT_INSTALLMENTS;

function FullNotice({ state }: { state: PaymentFormState }): ReactElement | null {
  if (!isFull(state)) return null;
  return (
    <p role="status" className={styles.searchStatus}>
      {formatMessage(copyPt.formatPayListFull, MAX_PAYMENT_INSTALLMENTS)}
    </p>
  );
}

function SearchFailure({ error, onRetry }: { error: object; onRetry: () => void }): ReactElement {
  if (isSignedOut(error))
    return (
      <div className={styles.searchStatus}>
        <SessionExpired onSignedIn={onRetry} />
      </div>
    );
  return (
    <div>
      <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
        {copyPt.searchFailedTryAgain}
      </Button>
    </div>
  );
}

const isSettled = (row: FinanceInstallmentRow): boolean => row.status === "PAID";

/** Settled charges stay out until asked for: the preview then says what to cancel in them. */
function SearchResults({
  rows,
  state,
  payers,
  fetching,
  typed,
}: {
  rows: FinanceInstallmentRow[] | null;
  state: PaymentFormState;
  payers: ReadonlyMap<string, string>;
  fetching: boolean;
  /** Settled charges are only offered to somebody looking for one. */
  typed: boolean;
}): ReactElement {
  const [showSettled, setShowSettled] = useState(false);
  if (!rows)
    return (
      <p role="status" className={styles.searchStatus}>
        {copyPt.searchingForReceptibles}
      </p>
    );
  const blocked = fetching || isFull(state);
  const chosen = new Set(state.draft.items.map(({ row }) => row.installmentId));
  const offered = rows.filter((row) => !chosen.has(row.installmentId));
  const settled = offered.filter((row) => isSettled(row));
  const available = offered.filter(
    (row) => row.collectibleBalanceCents > 0 || (showSettled && isSettled(row)),
  );
  return (
    <ul className={styles.results} aria-busy={fetching} data-loading={fetching || undefined}>
      {available.length === 0 && <li className={styles.meta}>{copyPt.payNoOtherCharge}</li>}
      {available.map((row) => (
        <li key={row.installmentId}>
          <button
            type="button"
            // Until the answer arrives the list is of another search, or from before a payment.
            aria-disabled={blocked || undefined}
            onClick={() => {
              if (!blocked) addCharge(row, state);
            }}
          >
            <Plus aria-hidden />
            <span className={styles.resultName}>
              {positionedChargeLabel(row)}{" "}
              <span className={styles.meta}>
                {studentNames(row)}
                {!payers.has(row.payer.id) && ` · ${row.payer.name}`}
              </span>
            </span>
            <span className={cn(styles.meta, "font-numeric")}>{formatDateOnlyBR(row.dueDate)}</span>
            <span className="font-numeric">
              {isSettled(row) ? copyPt.payAlreadySettled : money(row.collectibleBalanceCents)}
            </span>
          </button>
        </li>
      ))}
      {typed && !showSettled && settled.length > 0 && (
        <li>
          <PlainButton onClick={() => setShowSettled(true)}>
            {formatMessage(copyPt.formatPayShowSettled, settled.length)}
          </PlainButton>
        </li>
      )}
    </ul>
  );
}

/** The pressed result leaves the list; the amount it became is the next thing to check. */
function addCharge(row: FinanceInstallmentRow, state: PaymentFormState): void {
  state.dispatch({ type: "add", row, receiptId: crypto.randomUUID() });
  globalThis.requestAnimationFrame(() =>
    document
      .querySelector<HTMLInputElement>(`input[name="received-${row.installmentId}"]`)
      ?.focus({ preventScroll: true }),
  );
}

function SearchPagination({
  page,
  pages,
  setPage,
}: {
  page: number;
  pages: number;
  setPage: (page: number) => void;
}): ReactElement | null {
  if (pages <= 1) return null;
  return (
    <div className={styles.searchPages}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        {copyPt.previous}
      </Button>
      <span className={styles.meta}>{formatMessage(copyPt.formatPayPage, page, pages)}</span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={page >= pages}
        onClick={() => setPage(page + 1)}
      >
        {copyPt.next}
      </Button>
    </div>
  );
}
