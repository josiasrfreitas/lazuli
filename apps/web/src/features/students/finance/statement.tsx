"use client";
import { Fragment, useEffect, useMemo, useState, type ReactElement } from "react";
import { Button, Table, TableBody, TableCell, TableHeader, TableRow } from "@lazuli/ui";
import { Plus, Undo2 } from "lucide-react";
import {
  accountOf,
  byDate,
  chargeStatus,
  isOverdue,
  sameFacts,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { Choice, Pick } from "./inputs";
import {
  columnsOf,
  ChargeRow,
  GroupRow,
  HeadRow,
  OthersRow,
  WaitingRows,
  settledOf,
} from "./statement-rows";
import { UndoNegotiation, negotiationWords, negotiationsOf } from "./negotiations";
import { contractEditWords, contractEditsOf } from "./contract-edits";
import { useAtMost } from "~/lib/use-compact-columns";
import { useActions, useLedger, useStore } from "./store";
import type { Ledger } from "./use-ledger-saving";
import styles from "./statement.module.css";

const LOOSE = "loose";
const FADE = 160;
type Filter = "all" | "due" | "late" | "paid" | "canceled" | LedgerKind;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: copyPt.all },
  { id: "due", label: copyPt.receivable },
  { id: "late", label: copyPt.ledgerLateMany },
  { id: "paid", label: copyPt.ledgerPaidMany },
  { id: "TUITION", label: copyPt.tuitionPayments },
  { id: "MATERIAL", label: copyPt.books },
  { id: "ENROLLMENT_FEE", label: copyPt.feesLabelAlt },
  { id: "OTHER", label: copyPt.ledgerLooseMany },
];
/** Offered only when there is one. */
const CANCELED: { id: Filter; label: string } = {
  id: "canceled",
  label: copyPt.ledgerCanceledMany,
};
const EMPTY: LedgerFacts = { enrollments: [], charges: [] };
type Group = { key: string; enrollment: LedgerEnrollment | null; rows: Charge[]; touched: boolean };

function isShown(
  row: Charge,
  { filter, view, today }: { filter: Filter; view: LedgerFacts; today: string },
): boolean {
  if (filter === "all") return true;
  if (filter === "canceled") return row.canceled;
  if (filter !== "due" && filter !== "late" && filter !== "paid") return row.kind === filter;
  const account = accountOf(view, row);
  if (filter === "late") return isOverdue(account, today);
  const status = chargeStatus(account, today);
  if (filter === "paid") return status === "paid";
  return status === "late" || status === "open" || status === "partial";
}

const isTuition = ({ kind }: Charge): boolean => kind === "TUITION";
/** In an enrollment, its tuition and then the rest: books, fees and what was charged once. */
const tuitionFirst = (rows: readonly Charge[]): Charge[] => [
  ...rows.filter((row) => isTuition(row)),
  ...rows.filter((row) => !isTuition(row)),
];

/** Everything the list draws, worked out once for each saved state, proposal and filter. */
function groupsOf(input: {
  saved: LedgerFacts;
  proposal: LedgerFacts | null;
  filter: Filter;
  today: string;
}): { groups: Group[]; gone: Set<string>; before: Map<string, Charge> } {
  const { saved, proposal, filter, today } = input;
  const view = proposal ?? saved;
  const before = new Map(saved.charges.map((row) => [row.id, row]));
  const kept = new Set(view.charges.map(({ id }) => id));
  const goneRows = saved.charges.filter(({ id }) => !kept.has(id));
  const gone = new Set(goneRows.map(({ id }) => id));
  const changed = new Set(
    proposal
      ? [...view.charges, ...goneRows]
          .filter((row) => gone.has(row.id) || !sameFacts(before.get(row.id), row))
          .map(({ id }) => id)
      : [],
  );
  // What the open panel is changing never hides behind a filter.
  const visible = byDate([...view.charges, ...goneRows]).filter(
    (row) => changed.has(row.id) || isShown(row, { filter, view, today }),
  );
  const enrollments = [
    ...saved.enrollments.filter(({ id }) => !view.enrollments.some((item) => item.id === id)),
    ...view.enrollments,
  ].toSorted((left, right) => right.start.localeCompare(left.start));
  const known = new Set(enrollments.map(({ id }) => id));
  const group = (enrollment: LedgerEnrollment | null, rows: Charge[]): Group => ({
    key: enrollment?.id ?? LOOSE,
    enrollment,
    rows,
    touched: rows.some(({ id }) => changed.has(id)),
  });
  const loose = visible.filter(({ enrollmentId }) => !enrollmentId || !known.has(enrollmentId));
  return {
    before,
    gone,
    groups: [
      ...(loose.length > 0 ? [group(null, loose)] : []),
      ...enrollments.map((item) =>
        group(item, tuitionFirst(visible.filter(({ enrollmentId }) => enrollmentId === item.id))),
      ),
    ],
  };
}

function useFolds(groups: readonly Group[]): {
  folded: (group: Group) => boolean;
  leaving: string | null;
  fold: (group: Group) => void;
} {
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [leaving, setLeaving] = useState<string | null>(null);
  const many = groups.filter(({ enrollment }) => enrollment).length > 1;
  // What was changed stays open after it is saved, so the person sees where it went.
  const touched = groups.flatMap(({ key, touched: yes }) => (yes ? [key] : [])).join("|");
  useEffect(() => {
    if (!touched) return;
    setFolds((now) => ({
      ...now,
      ...Object.fromEntries(touched.split("|").map((key) => [key, false])),
    }));
  }, [touched]);
  useEffect(() => {
    if (leaving === null) return;
    // The lines fade before their room closes.
    const timer = setTimeout(() => {
      setFolds((now) => ({ ...now, [leaving]: true }));
      setLeaving(null);
    }, FADE);
    return () => clearTimeout(timer);
  }, [leaving]);
  const folded = (group: Group): boolean =>
    !group.touched && (folds[group.key] ?? (Boolean(group.enrollment?.endedOn) && many));
  return {
    folded,
    leaving,
    fold: (group) => {
      if (leaving === group.key) setLeaving(null);
      else if (folded(group)) setFolds((now) => ({ ...now, [group.key]: false }));
      else setLeaving(group.key);
    },
  };
}

/** The saved charges the filter lets through: only these can be picked, and stay picked. */
function usePickable(
  saved: LedgerFacts,
  { filter, today }: { filter: Filter; today: string },
): ReadonlySet<string> {
  const { picked, saving } = useStore();
  const { unpick } = useActions();
  const pickable = useMemo(
    () =>
      new Set(
        saved.charges
          .filter((row) => isShown(row, { filter, view: saved, today }))
          .map(({ id }) => id),
      ),
    [saved, filter, today],
  );
  useEffect(() => {
    const hidden = picked.filter((id) => !pickable.has(id));
    // While a save travels, the picked ones may already look as it leaves them.
    if (hidden.length > 0 && !saving) unpick(hidden);
  }, [picked, pickable, saving, unpick]);
  return pickable;
}

/** What the list shows, and the way to one charge more. */
function Toolbar({
  filter,
  filters,
  onChange,
}: {
  filter: Filter;
  filters: typeof FILTERS;
  onChange: (filter: Filter) => void;
}): ReactElement {
  const { ledger, open } = useStore();
  return (
    <div className={styles.toolbar} data-many={filters !== FILTERS || undefined}>
      <div className={styles.kinds}>
        <Choice hidden label={copyPt.show} onChange={onChange} options={filters} value={filter} />
      </div>
      <div className={styles.kind}>
        <Pick
          label={copyPt.ledgerKindOfCharge}
          onChange={(id) => onChange(filters.find((item) => item.id === id)?.id ?? "all")}
          options={filters}
          value={filter}
        />
      </div>
      <Button
        disabled={!ledger}
        onClick={() => open({ kind: "add" })}
        size="sm"
        type="button"
        variant="secondary"
      >
        <Plus aria-hidden="true" /> {copyPt.ledgerAddCharge}
      </Button>
    </div>
  );
}

const filtersFor = ({ charges }: LedgerFacts): typeof FILTERS =>
  charges.some(({ canceled }) => canceled) ? [...FILTERS, CANCELED] : FILTERS;

function NotLoaded({ retry }: { retry: () => void }): ReactElement {
  return (
    <div className={styles.blank} role="alert">
      <p>{copyPt.ledgerLoadFailed}</p>
      <Button onClick={retry} size="sm" type="button" variant="secondary">
        {copyPt.tryAgain}
      </Button>
    </div>
  );
}

/** Below this, even with the panel closed, the discount and the interest stay beside the price. */
const COMPACT = 1279;
function useDetailed(): boolean {
  const { target, picked } = useStore();
  const compact = useAtMost(COMPACT);
  return target.kind === "closed" && picked.length === 0 && !compact;
}

/** Everything that was charged and everything that came in. It is also the preview of any change. */
export function Statement(): ReactElement {
  const { ledger, proposal, today, load } = useStore();
  const detailed = useDetailed();
  const [chosen, setFilter] = useState<Filter>("all");
  const saved = ledger ?? EMPTY;
  const filters = filtersFor(saved);
  // The last canceled charge may be charged again while they are what is shown.
  const filter = filters.some(({ id }) => id === chosen) ? chosen : "all";
  const list = useMemo(
    () => groupsOf({ saved, proposal, filter, today }),
    [saved, proposal, filter, today],
  );
  const pickable = usePickable(saved, { filter, today });
  const blank = ledger?.charges.length === 0 && list.groups.length === 0;
  return (
    <section aria-label={copyPt.collectionsAndReceipts} className={styles.card}>
      <Toolbar filter={filter} filters={filters} onChange={setFilter} />
      <div className={styles.scroll} data-detailed={detailed}>
        <Table aria-busy={!ledger} aria-label={copyPt.charges} density="dense">
          <TableHeader sticky>
            <HeadRow detailed={detailed} />
          </TableHeader>
          <TableBody>
            {ledger ? <Groups {...list} {...{ detailed, filter, pickable, saved }} /> : null}
            {ledger || load.failed ? null : <WaitingRows />}
          </TableBody>
        </Table>
        {load.failed ? <NotLoaded retry={load.retry} /> : null}
        {blank ? <p className={styles.blank}>{copyPt.ledgerBlank}</p> : null}
      </div>
      <Foot />
    </section>
  );
}

function NoneRow({ detailed, filter }: { detailed: boolean; filter: Filter }): ReactElement {
  return (
    <TableRow interactive={false}>
      <TableCell />
      <TableCell colSpan={columnsOf(detailed)}>
        <span className={styles.none}>
          {filter === "all" ? copyPt.ledgerNoCharge : copyPt.ledgerNoneOfKind}
        </span>
      </TableCell>
    </TableRow>
  );
}

function Groups({
  groups,
  gone,
  before,
  filter,
  saved,
  detailed,
  pickable,
}: ReturnType<typeof groupsOf> & {
  filter: Filter;
  pickable: ReadonlySet<string>;
  saved: LedgerFacts;
  detailed: boolean;
}): ReactElement[] {
  const { proposal, target, picked, today } = useStore();
  const { folded, leaving, fold } = useFolds(groups);
  const view = proposal ?? saved;
  const { places } = useLedger().details;
  return groups.map((group) => {
    const { key, enrollment, rows } = group;
    const closed = folded(group);
    const own = saved.charges.filter((row) =>
      enrollment ? row.enrollmentId === enrollment.id : !row.enrollmentId,
    );
    return (
      <Fragment key={key}>
        <GroupRow
          detailed={detailed}
          current={target.kind === "enrollment" && target.id === enrollment?.id}
          enrollment={enrollment}
          folded={closed || leaving === key}
          onFold={() => fold(group)}
          pickable={own.flatMap(({ id }) => (pickable.has(id) ? [id] : []))}
          picked={picked}
          rows={own}
          settled={settledOf(saved, { rows: own, today })}
          today={today}
          was={saved.enrollments.find(({ id }) => id === enrollment?.id)}
        />
        {closed
          ? null
          : rows.map((row, index) => {
              const was = before.get(row.id);
              const previous = rows[index - 1];
              const parts = enrollment && previous && isTuition(previous) && !isTuition(row);
              return (
                <Fragment key={row.id}>
                  {parts ? <OthersRow detailed={detailed} /> : null}
                  <ChargeRow
                    charge={row}
                    enrollment={enrollment}
                    chosen={picked.includes(row.id)}
                    pickable={pickable.has(row.id)}
                    detailed={detailed}
                    current={
                      target.kind === "charge" && target.id === row.id && picked.length === 0
                    }
                    account={accountOf(gone.has(row.id) ? saved : view, row)}
                    gone={gone.has(row.id)}
                    place={gone.has(row.id) ? undefined : places[row.id]}
                    proposing={proposal !== null}
                    today={today}
                    was={was}
                    wasAccount={was && accountOf(saved, was)}
                  />
                </Fragment>
              );
            })}
        {!closed && rows.length === 0 ? <NoneRow {...{ detailed, filter }} /> : null}
      </Fragment>
    );
  });
}

type Done = { at: string } | null | undefined;
const isAfter = (row: { at: string }, others: readonly Done[]): boolean =>
  others.every((other) => row.at > (other?.at ?? ""));

/** The last thing that was done, always with its way back. */
function Foot(): ReactElement {
  const { ledger } = useStore();
  const [undoing, setUndoing] = useState<string | null>(null);
  return (
    <div aria-live="polite" className={styles.foot}>
      {ledger ? (
        <LastDone ledger={ledger} setUndoing={setUndoing} undoing={undoing} />
      ) : (
        <LastChange last={undefined} />
      )}
    </div>
  );
}

type Undoing = { undoing: string | null; setUndoing: (chargeId: string | null) => void };
function LastDone({ ledger, ...undoing }: Undoing & { ledger: Ledger }): ReactElement {
  const last = ledger.changes.findLast(({ undone }) => !undone);
  const negotiation = negotiationsOf(ledger).find(({ undone }) => !undone);
  const edit = contractEditsOf(ledger).find(({ undone }) => !undone);
  if (edit && isAfter(edit, [last, negotiation]))
    return (
      <>
        <p key={edit.id}>{contractEditWords(ledger, edit)}</p>
        {/* Whether it can still go back is said there, beside what it changed. */}
        <SeeChanges />
      </>
    );
  if (negotiation && isAfter(negotiation, [last]))
    return <LastNegotiation {...undoing} ledger={ledger} negotiation={negotiation} />;
  return <LastChange last={last} />;
}

function LastNegotiation({
  ledger,
  negotiation,
  undoing,
  setUndoing,
}: Undoing & {
  ledger: Ledger;
  negotiation: ReturnType<typeof negotiationsOf>[number];
}): ReactElement {
  const { open, saving } = useStore();
  return (
    <>
      <p key={negotiation.id}>{negotiationWords(ledger, negotiation)}</p>
      <Button
        disabled={saving}
        onClick={() => {
          const [row, ...others] = negotiation.rows;
          // Each charge of it is undone by itself, so with several the person chooses.
          if (row && others.length === 0) setUndoing(row.chargeId);
          else open({ kind: "log" });
        }}
        size="sm"
        type="button"
        variant="secondary"
      >
        <Undo2 aria-hidden="true" /> {copyPt.undo}
      </Button>
      <SeeChanges />
      {undoing ? <UndoNegotiation chargeId={undoing} onClose={() => setUndoing(null)} /> : null}
    </>
  );
}

function LastChange({ last }: { last: Ledger["changes"][number] | undefined }): ReactElement {
  const { revert, saving } = useStore();
  return (
    <>
      {last ? (
        <>
          <p data-shared={last.others.length > 0 || undefined} key={last.id}>
            {last.text}
          </p>
          <Button
            disabled={saving}
            onClick={() => revert(last)}
            size="sm"
            type="button"
            variant="secondary"
          >
            <Undo2 aria-hidden="true" /> {copyPt.undo}
          </Button>
        </>
      ) : (
        <p>{copyPt.ledgerCanUndo}</p>
      )}
      <SeeChanges />
    </>
  );
}
function SeeChanges(): ReactElement {
  const { ledger, open } = useStore();
  return (
    <Button
      disabled={!ledger}
      onClick={() => open({ kind: "log" })}
      size="sm"
      type="button"
      variant="secondary"
    >
      {copyPt.ledgerSeeChanges}
    </Button>
  );
}
