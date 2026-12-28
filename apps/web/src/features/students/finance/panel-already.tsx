"use client";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { Panel } from "./panel";
import { useStore } from "./store";
import styles from "./panel.module.css";

/** Instead of the form: with the thing already done, what the form offers next is the opposite. */
export function AlreadyPanel({ text }: { text: string }): ReactElement {
  const { dismiss, target } = useStore();
  return (
    <Panel
      aside={
        target.kind === "charge" ? (
          <Button onClick={dismiss} size="sm" type="button" variant="ghost">
            {copyPt.ledgerSeeCharge}
          </Button>
        ) : null
      }
      title={text}
    >
      <p className={styles.quiet} role="alert">
        {copyPt.ledgerAlreadyNothing}
      </p>
    </Panel>
  );
}
