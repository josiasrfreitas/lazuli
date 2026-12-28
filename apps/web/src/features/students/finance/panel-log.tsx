"use client";
import { Fragment, useState, type ReactElement, type ReactNode } from "react";
import { STUDENT_STATUS_LABELS, type StudentLedger } from "@lazuli/validators";
import { formatDateOnlyBR as date } from "~/lib/format";
import { UndoTerminationDialog } from "../profile/undo-termination-dialog";
import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { ContractEdits, contractEditsOf, type ContractEdit } from "./contract-edits";
import { Negotiations, negotiatedAfter, negotiationsOf, type Negotiation } from "./negotiations";
import { Panel } from "./panel";
import { useLedger, useStore } from "./store";
import { changeLines, enrollmentTitle, lineWords, otherLines, plural } from "./texts";
import { undoEffects } from "./undo-effects";
import styles from "./panel.module.css";

const SHOWN = 4;
type Ended = StudentLedger["details"]["endedElsewhere"][number];
const ENDED: Record<Ended["kind"], string> = {
  WITHDRAWAL: copyPt.ledgerEndedOldLeft,
  PAUSE: copyPt.ledgerEndedOldPaused,
  COMPLETION: copyPt.ledgerEndedOldFinished,
};
const UNDO: Record<Ended["kind"], string> = {
  WITHDRAWAL: copyPt.undoTermination,
  PAUSE: copyPt.undoPause,
  COMPLETION: copyPt.renewalUndoFinish,
};

type Change = StudentLedger["changes"][number];
/** Only an ending moves the student's situation; the other changes say nothing about it. */
function situationAfter(
  { returnsTo, status }: StudentLedger["details"],
  { id, reach }: { id: string; reach: "only" | "since" },
): string | null {
  const back = returnsTo[id];
  if (!back) return null;
  const to = back[reach];
  return to
    ? formatMessage(copyPt.ledgerReturnsTo, STUDENT_STATUS_LABELS[to])
    : formatMessage(copyPt.ledgerStatusChosenSince, STUDENT_STATUS_LABELS[status]);
}

type Span = { after: string | undefined; until: string | undefined };
const between = <T extends { at: string }>(rows: T[], { after, until }: Span): T[] =>
  rows.filter((row) => (!after || row.at > after) && (!until || row.at <= until));
type Elsewhere = { ended: Ended[]; negotiations: Negotiation[]; edits: ContractEdit[] };
/** What was done in other places between two changes. */
function Meanwhile({ elsewhere, ...span }: Span & { elsewhere: Elsewhere }): ReactElement {
  return (
    <>
      <EndedBefore rows={between(elsewhere.ended, span)} />
      <Negotiations rows={between(elsewhere.negotiations, span)} />
      <ContractEdits rows={between(elsewhere.edits, span)} />
    </>
  );
}

/** Every saved change, with the value there was and the value there is, and its way back. */
export function LogPanel(): ReactElement {
  const ledger = useLedger();
  const changes = ledger.changes.toReversed();
  const elsewhere: Elsewhere = {
    ended: ledger.details.endedElsewhere,
    negotiations: negotiationsOf(ledger),
    edits: contractEditsOf(ledger),
  };
  const { ended, negotiations, edits } = elsewhere;
  // Going back to before a change undoes the ones after it too, so one held back holds it.
  const held = changes.map((change) => !change.undone && negotiatedAfter(ledger, change));
  return (
    <Panel note={copyPt.ledgerLogNote} title={copyPt.ledgerLog}>
      {changes.length + ended.length + negotiations.length + edits.length === 0 ? (
        <p className={styles.quiet}>{copyPt.ledgerNoChanges}</p>
      ) : null}
      {changes.map((change, index) => {
        // The editions of the contract stay where they are, so nothing goes back across one.
        const isEditedAfter = edits.some(({ at, undone }) => !undone && at > change.at);
        const since =
          index > 0 && !change.undone && !isEditedAfter && !held.slice(0, index + 1).some(Boolean);
        return (
          <Fragment key={change.id}>
            <Meanwhile after={change.at} elsewhere={elsewhere} until={changes[index - 1]?.at} />
            <ChangeEntry change={change} held={held[index] ?? false} since={since} />
          </Fragment>
        );
      })}
      <Meanwhile after={undefined} elsewhere={elsewhere} until={changes.at(-1)?.at} />
    </Panel>
  );
}

function ChangeValues({ change }: { change: Change }): ReactElement {
  const lines = changeLines(change, useLedger());
  const more = lines.length - SHOWN;
  return (
    <ul className={styles.values}>
      {lines.slice(0, SHOWN).map((line) => (
        <li key={line.id}>{lineWords(line)}</li>
      ))}
      {more > 0 ? (
        <li>{plural(more, [copyPt.ledgerMoreValuesOne, copyPt.ledgerMoreValuesMany])}</li>
      ) : null}
      {otherLines(change).map((line) => (
        <li key={line.id}>{lineWords(line)}</li>
      ))}
    </ul>
  );
}

type Undoing = { change: Change; studentName: string; today: string };
/** What undoing only this one does to the money and to the student. */
function onlyWords(ledger: StudentLedger, undoing: Undoing): string | null {
  const { id, undone, newPayer } = undoing.change;
  const effects = undoEffects(ledger, { ...undoing, since: false });
  return words(
    effects.reachesOthers ? effects.words : null,
    effects.terms,
    undone ? null : situationAfter(ledger.details, { id, reach: "only" }),
    newPayer && !undone ? formatMessage(copyPt.ledgerPayerStays, newPayer) : null,
  );
}
function sinceWords(ledger: StudentLedger, undoing: Undoing): string | null {
  const back = undoEffects(ledger, { ...undoing, since: true });
  const { id } = undoing.change;
  return words(back.words, back.terms, situationAfter(ledger.details, { id, reach: "since" }));
}

function ChangeEntry({
  change,
  held,
  since,
}: {
  change: Change;
  /** Something negotiated afterwards counts on it. */
  held: boolean;
  /** It can also go back to before this change, with the ones after it. */
  since: boolean;
}): ReactElement {
  const { revert, saving, studentName, today } = useStore();
  const ledger = useLedger();
  const undoing = { change, studentName, today };
  return (
    <div className={styles.entry} data-undone={change.undone || undefined}>
      <p>{change.text}</p>
      <ChangeValues change={change} />
      {held ? (
        <p className={styles.quiet}>{copyPt.ledgerNegotiatedAfter}</p>
      ) : (
        <WayBack
          disabled={saving}
          effects={onlyWords(ledger, undoing)}
          onPress={() => revert(change)}
        >
          {change.undone ? copyPt.scheduleRemakeApply : copyPt.undo}
        </WayBack>
      )}
      {since ? (
        <WayBack
          disabled={saving}
          effects={sinceWords(ledger, undoing)}
          onPress={() => revert(change, true)}
        >
          {copyPt.ledgerBackToBefore}
        </WayBack>
      ) : null}
    </div>
  );
}

const words = (...parts: (string | null | undefined)[]): string | null =>
  parts.filter(Boolean).join(" ") || null;

/** Ended on an older screen: it is no change of this list, and it is undone by the contract. */
function EndedBefore({ rows }: { rows: Ended[] }): ReactElement {
  const ledger = useLedger();
  const { enrollments } = ledger;
  const [undoing, setUndoing] = useState<Ended | null>(null);
  return (
    <>
      {rows.map((row) => {
        const enrollment = enrollments.find(({ id }) => id === row.enrollmentId);
        const title = enrollment ? enrollmentTitle(enrollment, ledger) : copyPt.contract;
        return (
          <div className={styles.entry} key={row.contractId}>
            <p>{formatMessage(ENDED[row.kind], title, date(row.on))}</p>
            <WayBack disabled={false} effects={null} onPress={() => setUndoing(row)}>
              {UNDO[row.kind]}
            </WayBack>
          </div>
        );
      })}
      {undoing ? (
        <UndoTerminationDialog
          contractId={undoing.contractId}
          kind={undoing.kind}
          onClose={() => setUndoing(null)}
        />
      ) : null}
    </>
  );
}

/** What pressing it does to the money of each student is beside it, before it is pressed. */
function WayBack({
  children,
  effects,
  disabled,
  onPress,
}: {
  children: ReactNode;
  effects: string | null;
  disabled: boolean;
  onPress: () => void;
}): ReactElement {
  return (
    <div className={styles.back}>
      <button className={styles.link} disabled={disabled} onClick={onPress} type="button">
        {children}
      </button>
      {effects ? <span>{effects}</span> : null}
    </div>
  );
}
