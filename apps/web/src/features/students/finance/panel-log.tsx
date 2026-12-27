"use client";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { Panel } from "./panel";
import { useLedger, useStore } from "./store";
import { changeLines, plural } from "./texts";
import styles from "./panel.module.css";

const SHOWN = 4;

/** Every saved change, with the value there was and the value there is, and its way back. */
export function LogPanel(): ReactElement {
  const { revert, saving } = useStore();
  const changes = useLedger().changes.toReversed();
  return (
    <Panel note={copyPt.ledgerLogNote} title={copyPt.ledgerLog}>
      {changes.length === 0 ? <p className={styles.quiet}>{copyPt.ledgerNoChanges}</p> : null}
      {changes.map((change, index) => {
        const lines = changeLines(change);
        const more = lines.length - SHOWN;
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
            </ul>
            <Button
              disabled={saving}
              onClick={() => revert(change)}
              size="sm"
              type="button"
              variant="link"
            >
              {change.undone ? copyPt.scheduleRemakeApply : copyPt.undo}
            </Button>
            {index > 0 && !change.undone ? (
              <button
                className={styles.link}
                disabled={saving}
                onClick={() => revert(change, true)}
                type="button"
              >
                {copyPt.ledgerBackToBefore}
              </button>
            ) : null}
          </div>
        );
      })}
    </Panel>
  );
}
