"use client";
import type { ReactElement, ReactNode } from "react";
import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { Panel } from "./panel";
import { useLedger, useStore } from "./store";
import { changeLines, otherLines, plural } from "./texts";
import { undoEffects } from "./undo-effects";
import styles from "./panel.module.css";

const SHOWN = 4;

/** Every saved change, with the value there was and the value there is, and its way back. */
export function LogPanel(): ReactElement {
  const { revert, saving, studentName } = useStore();
  const ledger = useLedger();
  const changes = ledger.changes.toReversed();
  return (
    <Panel note={copyPt.ledgerLogNote} title={copyPt.ledgerLog}>
      {changes.length === 0 ? <p className={styles.quiet}>{copyPt.ledgerNoChanges}</p> : null}
      {changes.map((change, index) => {
        const lines = changeLines(change);
        const more = lines.length - SHOWN;
        const effects = undoEffects(ledger, { change, since: false, studentName });
        const since = index > 0 && !change.undone;
        const back = since ? undoEffects(ledger, { change, since, studentName }) : null;
        return (
          <div className={styles.entry} data-undone={change.undone || undefined} key={change.id}>
            <p>{change.text}</p>
            <ul className={styles.values}>
              {lines.slice(0, SHOWN).map((line) => (
                <li key={line.id}>
                  {formatMessage(copyPt.ledgerBeforeAfter, line.label, line.before, line.after)}
                </li>
              ))}
              {more > 0 ? (
                <li>{plural(more, [copyPt.ledgerMoreValuesOne, copyPt.ledgerMoreValuesMany])}</li>
              ) : null}
              {otherLines(change).map((line) => (
                <li key={line.id}>
                  {formatMessage(copyPt.ledgerBeforeAfter, line.label, line.before, line.after)}
                </li>
              ))}
            </ul>
            <WayBack
              disabled={saving}
              effects={effects?.reachesOthers ? effects.words : null}
              onPress={() => revert(change)}
            >
              {change.undone ? copyPt.scheduleRemakeApply : copyPt.undo}
            </WayBack>
            {since ? (
              <WayBack
                disabled={saving}
                effects={back?.words ?? null}
                onPress={() => revert(change, true)}
              >
                {copyPt.ledgerBackToBefore}
              </WayBack>
            ) : null}
          </div>
        );
      })}
    </Panel>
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
