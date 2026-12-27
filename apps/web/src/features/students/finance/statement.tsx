"use client";
import { Fragment, useEffect, useMemo, useState, type ReactElement } from "react";
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@lazuli/ui";
import { Plus, Undo2 } from "lucide-react";
import {
  byDate,
  chargeStatus,
  enrollmentOf,
  placesOf,
  sameFacts,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
} from "@lazuli/domain/student-ledger";
import copyPt from "../../../i18n/pt";
import { Choice } from "./inputs";
import { COLUMNS, ChargeRow, GroupRow, WaitingRows } from "./statement-rows";
import { useStore } from "./store";
import styles from "./statement.module.css";

const LOOSE = "loose";
const FADE = 160;
type Filter = "all" | "due" | LedgerKind;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: copyPt.ledgerAll },
  { id: "due", label: copyPt.ledgerToReceive },
  { id: "TUITION", label: copyPt.ledgerTuitions },
  { id: "MATERIAL", label: copyPt.ledgerBooks },
  { id: "ENROLLMENT_FEE", label: copyPt.ledgerFees },
  { id: "OTHER", label: copyPt.ledgerLooseMany },
];
const EMPTY: LedgerFacts = { enrollments: [], charges: [] };
type Group = { key: string; enrollment: LedgerEnrollment | null; rows: Charge[]; touched: boolean };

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
  const visible = byDate([...view.charges, ...goneRows]).filter((row) => {
    // What the open panel is changing never hides behind a filter.
    if (filter === "all" || changed.has(row.id)) return true;
    if (filter !== "due") return row.kind === filter;
    const status = chargeStatus(row, enrollmentOf(row, view.enrollments), today);
    return status === "late" || status === "open" || status === "partial";
  });
  const enrollments = [
    ...saved.enrollments.filter(({ id }) => !view.enrollments.some((item) => item.id === id)),
    ...view.enrollments,
  ].toSorted((a, b) => b.start.localeCompare(a.start));
  const known = new Set(enrollments.map(({ id }) => id));
  const group = (key: string, enrollment: LedgerEnrollment | null, rows: Charge[]): Group => ({
    key,
    enrollment,
    rows,
    touched: rows.some(({ id }) => changed.has(id)),
  });
  const loose = visible.filter(({ enrollmentId }) => !enrollmentId || !known.has(enrollmentId));
  return {
    before,
    gone,
    groups: [
      ...(loose.length > 0 ? [group(LOOSE, null, loose)] : []),
      ...enrollments.map((item) =>
        group(
          item.id,
          item,
          visible.filter(({ enrollmentId }) => enrollmentId === item.id),
        ),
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

/** Everything that was charged and everything that came in. It is also the preview of any change. */
export function Statement(): ReactElement {
  const { ledger, proposal, open, today, load } = useStore();
  const [filter, setFilter] = useState<Filter>("all");
  const saved = ledger ?? EMPTY;
  const list = useMemo(
    () => groupsOf({ saved, proposal, filter, today }),
    [saved, proposal, filter, today],
  );
  const blank = ledger?.charges.length === 0 && list.groups.length === 0;
  return (
    <section aria-label={copyPt.ledgerListLabel} className={styles.card}>
      <div className={styles.toolbar}>
        <Choice
          hidden
          label={copyPt.ledgerShow}
          onChange={setFilter}
          options={FILTERS}
          value={filter}
        />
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
      <div className={styles.scroll}>
        <Table
          aria-busy={!ledger}
          aria-label={copyPt.ledgerCharges}
          className={styles.table}
          density="dense"
        >
          <TableHeader sticky>
            <TableRow interactive={false}>
              <TableHead className="w-10" />
              <TableHead>{copyPt.ledgerCharge}</TableHead>
              <TableHead className="w-28">{copyPt.ledgerDue}</TableHead>
              <TableHead className="w-28 text-right">{copyPt.ledgerAmount}</TableHead>
              <TableHead className="w-48 pl-6">{copyPt.ledgerReceived}</TableHead>
              <TableHead className="w-60">{copyPt.ledgerSituation}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger ? <Groups {...list} filter={filter} saved={saved} /> : null}
            {ledger || load.failed ? null : <WaitingRows />}
          </TableBody>
        </Table>
        {load.failed ? (
          <div className={styles.blank} role="alert">
            <p>{copyPt.ledgerLoadFailed}</p>
            <Button onClick={load.retry} size="sm" type="button" variant="secondary">
              {copyPt.ledgerTryAgain}
            </Button>
          </div>
        ) : null}
        {blank ? <p className={styles.blank}>{copyPt.ledgerBlank}</p> : null}
      </div>
      <Foot />
    </section>
  );
}

function Groups({
  groups,
  gone,
  before,
  filter,
  saved,
}: ReturnType<typeof groupsOf> & { filter: Filter; saved: LedgerFacts }): ReactElement[] {
  const { proposal, target, picked, today } = useStore();
  const { folded, leaving, fold } = useFolds(groups);
  const view = proposal ?? saved;
  const places = placesOf(view.charges);
  return groups.map((group) => {
    const { key, enrollment, rows } = group;
    const closed = folded(group);
    return (
      <Fragment key={key}>
        <GroupRow
          current={target.kind === "enrollment" && target.id === enrollment?.id}
          enrollment={enrollment}
          folded={closed || leaving === key}
          onFold={() => fold(group)}
          picked={picked}
          rows={saved.charges.filter((row) =>
            enrollment ? row.enrollmentId === enrollment.id : !row.enrollmentId,
          )}
          today={today}
          was={saved.enrollments.find(({ id }) => id === enrollment?.id)}
        />
        {closed
          ? null
          : rows.map((row) => {
              const was = before.get(row.id);
              return (
                <ChargeRow
                  charge={row}
                  chosen={picked.includes(row.id)}
                  current={target.kind === "charge" && target.id === row.id && picked.length === 0}
                  enrollment={enrollmentOf(row, view.enrollments)}
                  gone={gone.has(row.id)}
                  key={row.id}
                  place={gone.has(row.id) || !row.enrollmentId ? undefined : places.get(row.id)}
                  proposing={proposal !== null}
                  today={today}
                  was={was}
                  wasEnrollment={was && enrollmentOf(was, saved.enrollments)}
                />
              );
            })}
        {!closed && rows.length === 0 ? (
          <TableRow interactive={false}>
            <TableCell />
            <TableCell colSpan={COLUMNS - 1}>
              <span className={styles.none}>
                {filter === "all" ? copyPt.ledgerNoCharge : copyPt.ledgerNoneOfKind}
              </span>
            </TableCell>
          </TableRow>
        ) : null}
      </Fragment>
    );
  });
}

/** The last thing that was done, always with its way back. */
function Foot(): ReactElement {
  const { ledger, open, revert, locked, readOnly } = useStore();
  const last = ledger?.changes.findLast(({ undone }) => !undone);
  return (
    <div aria-live="polite" className={styles.foot}>
      {last ? (
        <>
          <p key={last.id}>{last.text}</p>
          <Button
            disabled={locked}
            onClick={() => revert(last)}
            size="sm"
            type="button"
            variant="link"
          >
            <Undo2 aria-hidden="true" /> {copyPt.ledgerUndo}
          </Button>
        </>
      ) : (
        <p>{readOnly ? copyPt.ledgerReadOnly : copyPt.ledgerCanUndo}</p>
      )}
      <Button
        disabled={!ledger}
        onClick={() => open({ kind: "log" })}
        size="sm"
        type="button"
        variant="link"
      >
        {copyPt.ledgerSeeChanges}
      </Button>
    </div>
  );
}
