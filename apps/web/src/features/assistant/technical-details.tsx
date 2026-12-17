"use client";

import type { AnswerDetails, AnswerToolDetail } from "@lazuli/api";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@lazuli/ui/components/collapsible";
import { cn } from "@lazuli/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import type { ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import styles from "./technical-details.module.css";

function Call({ call }: { call: AnswerToolDetail }): ReactElement {
  const failed = call.outcome === "refused" || call.outcome === "failed";
  const kind =
    call.tool === "read" ? copyPt.assistantDetailsRead : copyPt.assistantDetailsCalculate;
  const rows =
    call.rows === undefined ? null : formatMessage(copyPt.assistantDetailsRows, call.rows);
  return (
    <li>
      <Collapsible>
        <CollapsibleTrigger render={<button className={styles.call} type="button" />}>
          <ChevronRight aria-hidden="true" className={styles.chevron} />
          <span className={styles.kind}>{kind}</span>
          <span className={cn(styles.outcome, failed && styles.failed)}>
            {call.code ?? call.outcome}
          </span>
          {rows ? <span>{rows}</span> : null}
          <span className={styles.time}>{`${String(call.duration_ms)} ms`}</span>
        </CollapsibleTrigger>
        <CollapsibleContent motion="fade">
          <pre className={styles.code}>{call.input}</pre>
          {call.message ? (
            <p className={styles.told}>
              <span>{copyPt.assistantDetailsTold}: </span>
              {call.message}
            </p>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

function Pieces({ details }: { details: AnswerDetails }): ReactElement | null {
  const refused = details.pieces.filter((piece) => piece.outcome !== "accepted");
  if (refused.length === 0) return null;
  return (
    <p className={styles.pieces}>
      <span className={styles.kind}>{copyPt.assistantDetailsPieces}</span>
      {refused
        .map(
          (piece) =>
            `${piece.type} ${piece.code ?? piece.outcome} (${formatMessage(copyPt.assistantDetailsAttempt, piece.attempt)})`,
        )
        .join(" · ")}
    </p>
  );
}

/**
 * What an answer did, for the developer's account only: the server sends it to no one else, and
 * nothing keeps it after the page closes. Closed until asked for, in every answer.
 */
export function TechnicalDetails({ details }: { details: AnswerDetails }): ReactElement {
  const summary = formatMessage(
    copyPt.assistantDetailsSummary,
    details.steps,
    details.tools.length,
  );
  return (
    <div className={styles.details}>
      <Collapsible>
        <CollapsibleTrigger render={<button className={styles.trigger} type="button" />}>
          <ChevronRight aria-hidden="true" className={styles.chevron} />
          {copyPt.assistantDetails}
          <span className={styles.summary}>{summary}</span>
        </CollapsibleTrigger>
        <CollapsibleContent motion="fade">
          <ol className={styles.calls}>
            {details.tools.map((call, index) => (
              <Call call={call} key={index} />
            ))}
          </ol>
          <Pieces details={details} />
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
