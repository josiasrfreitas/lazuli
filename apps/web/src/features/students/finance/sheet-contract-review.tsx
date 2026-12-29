"use client";
import { useEffect, useRef, type ReactElement } from "react";
import { Input } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { RestructureWarnings } from "../profile/contract-restructure-review";
import { reachText } from "../profile/contract-terms-model";
import type { ContractPreview } from "../profile/use-contract-change";
import { Field } from "./inputs";
import styles from "./sheet.module.css";

/** What the server answered, told in the words the history will keep. */
export function ContractReview({
  preview,
  reason,
  onReason,
}: {
  preview: ContractPreview;
  reason: string;
  onReason: (reason: string) => void;
}): ReactElement {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const lines = preview.changes.split("; ").filter(Boolean);
  const reach = preview.termsReach && reachText(preview.termsReach);
  return (
    <section className={styles.review}>
      <h3 ref={title} tabIndex={-1}>
        {copyPt.contractSheetWillChange}
      </h3>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {reach ? <p className={styles.quiet}>{reach}</p> : null}
      <RestructureWarnings warnings={preview.warnings} />
      <Field hint={copyPt.scheduleReasonHint} label={copyPt.scheduleReasonOptional} wide>
        {(id) => (
          <Input
            id={id}
            maxLength={2000}
            onChange={(event) => onReason(event.target.value)}
            size="sm"
            value={reason}
          />
        )}
      </Field>
    </section>
  );
}
