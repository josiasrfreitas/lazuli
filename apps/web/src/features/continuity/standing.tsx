"use client";
import type { ReactElement, ReactNode } from "react";
import { Badge } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatAttendancePercent, formatBRLFromCents } from "~/lib/format";
import { compactSchedule } from "~/features/class-formation/shared";
import type { Continuity, Study } from "./continuity-model";
import styles from "./continuity.module.css";

const score = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function Fact({
  label,
  attention = false,
  children,
}: {
  label: string;
  attention?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <div data-attention={attention || undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function resultLabel({ decision, academics }: Study): string {
  if (decision)
    return decision === "APPROVED" ? copyPt.continuityApproved : copyPt.continuityRepeat;
  return academics.gradesIncomplete ? copyPt.continuityNoResult : copyPt.continuityToConfirm;
}

/** Where the student stands. It informs the conversation and never holds it. */
export function Standing({
  study,
  finance,
}: {
  study: Study;
  finance: Continuity["finance"];
}): ReactElement {
  const { academics } = study;
  return (
    <section className={styles.standing} aria-label={copyPt.continuityWhereTheyStand}>
      <p className={styles.current}>
        <strong>{study.stage.name}</strong>
        <span>
          {[
            compactSchedule(study.origin.slots as Parameters<typeof compactSchedule>[0]),
            study.teacher,
            study.semester,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </p>
      <dl className={styles.facts}>
        <Fact label={copyPt.continuityResult} attention={study.decision === "REPEAT"}>
          {resultLabel(study)}
        </Fact>
        <Fact label={copyPt.continuityAverage} attention={academics.grades === "NEEDS_SUPPORT"}>
          {academics.gradeAverage === null
            ? copyPt.continuityNoGrades
            : score.format(academics.gradeAverage)}
        </Fact>
        <Fact label={copyPt.attendance} attention={academics.attendanceFlagged}>
          {academics.attendance === null
            ? copyPt.continuityNoAttendance
            : formatAttendancePercent(academics.attendance)}
        </Fact>
        {finance && (
          <Fact label={copyPt.continuityOverdue} attention={finance.overdueCents > 0}>
            {finance.overdueCents > 0
              ? formatBRLFromCents(finance.overdueCents)
              : copyPt.continuityNothingOverdue}
          </Fact>
        )}
      </dl>
      {study.signals.length > 0 && (
        <p className={styles.signals}>
          {study.signals.map((signal) => (
            <Badge key={signal} variant="warning">
              {signal}
            </Badge>
          ))}
        </p>
      )}
    </section>
  );
}
