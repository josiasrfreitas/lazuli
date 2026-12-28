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

/** Every saved change, with the value there was and the value there is, and its way back. */
export function LogPanel(): ReactElement {
  const { revert, saving, studentName, today } = useStore();
  const ledger = useLedger();
  const changes = ledger.changes.toReversed();
  const { endedElsewhere, returnsTo, status } = ledger.details;
  // Only an ending moves the student's situation; the other changes say nothing about it.
  const situation = (id: string, reach: "only" | "since"): string | null => {
    const back = returnsTo[id];
    if (!back) return null;
    const to = back[reach];
    return to
      ? formatMessage(copyPt.ledgerReturnsTo, STUDENT_STATUS_LABELS[to])
      : formatMessage(copyPt.ledgerStatusChosenSince, STUDENT_STATUS_LABELS[status]);
  };
  const oldUntil = (at: string | undefined, from: string | undefined): Ended[] =>
    endedElsewhere.filter((row) => (!at || row.at > at) && (!from || row.at <= from));
  const negotiations = negotiationsOf(ledger);
  const negotiatedUntil = (at: string | undefined, from: string | undefined): Negotiation[] =>
    negotiations.filter((row) => (!at || row.at > at) && (!from || row.at <= from));
  const edits = contractEditsOf(ledger);
  const editedUntil = (at: string | undefined, from: string | undefined): ContractEdit[] =>
    edits.filter((row) => (!at || row.at > at) && (!from || row.at <= from));
  // Going back to before a change undoes the ones after it too, so one held back holds it.
  const held = changes.map((change) => !change.undone && negotiatedAfter(ledger, change));
  return (
    <Panel note={copyPt.ledgerLogNote} title={copyPt.ledgerLog}>
      {changes.length + endedElsewhere.length + negotiations.length + edits.length === 0 ? (
        <p className={styles.quiet}>{copyPt.ledgerNoChanges}</p>
      ) : null}
      {changes.map((change, index) => {
        const lines = changeLines(change);
        const more = lines.length - SHOWN;
        const effects = undoEffects(ledger, { change, since: false, studentName, today });
        // The editions of the contract stay where they are, so nothing goes back across one.
        const isEditedAfter = edits.some(({ at, undone }) => !undone && at > change.at);
        const since =
          index > 0 && !change.undone && !isEditedAfter && !held.slice(0, index + 1).some(Boolean);
        const back = since ? undoEffects(ledger, { change, since, studentName, today }) : null;
        const only = change.undone ? null : situation(change.id, "only");
        return (
          <Fragment key={change.id}>
            <EndedBefore rows={oldUntil(change.at, changes[index - 1]?.at)} />
            <Negotiations rows={negotiatedUntil(change.at, changes[index - 1]?.at)} />
            <ContractEdits rows={editedUntil(change.at, changes[index - 1]?.at)} />
            <div className={styles.entry} data-undone={change.undone || undefined}>
              <p>{change.text}</p>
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
              {held[index] ? (
                <p className={styles.quiet}>{copyPt.ledgerNegotiatedAfter}</p>
              ) : (
                <WayBack
                  disabled={saving}
                  effects={words(
                    effects.reachesOthers ? effects.words : null,
                    effects.terms,
                    only,
                    change.newPayer && !change.undone
                      ? formatMessage(copyPt.ledgerPayerStays, change.newPayer)
                      : null,
                  )}
                  onPress={() => revert(change)}
                >
                  {change.undone ? copyPt.scheduleRemakeApply : copyPt.undo}
                </WayBack>
              )}
              {since ? (
                <WayBack
                  disabled={saving}
                  effects={words(back?.words, back?.terms, situation(change.id, "since"))}
                  onPress={() => revert(change, true)}
                >
                  {copyPt.ledgerBackToBefore}
                </WayBack>
              ) : null}
            </div>
          </Fragment>
        );
      })}
      <EndedBefore rows={oldUntil(undefined, changes.at(-1)?.at)} />
      <Negotiations rows={negotiatedUntil(undefined, changes.at(-1)?.at)} />
      <ContractEdits rows={editedUntil(undefined, changes.at(-1)?.at)} />
    </Panel>
  );
}

const words = (...parts: (string | null | undefined)[]): string | null =>
  parts.filter(Boolean).join(" ") || null;

/** Ended on an older screen: it is no change of this list, and it is undone by the contract. */
function EndedBefore({ rows }: { rows: Ended[] }): ReactElement {
  const { enrollments } = useLedger();
  const [undoing, setUndoing] = useState<Ended | null>(null);
  return (
    <>
      {rows.map((row) => {
        const enrollment = enrollments.find(({ id }) => id === row.enrollmentId);
        const title = enrollment ? enrollmentTitle(enrollment) : copyPt.contract;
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
