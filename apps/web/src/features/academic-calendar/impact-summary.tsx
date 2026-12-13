"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, CalendarX2, ChevronDown, TriangleAlert, UserRound } from "lucide-react";
import { Alert } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import styles from "./impact.module.css";

export type ImpactPreview = RouterOutputs["calendar"]["academic"]["changes"]["preview"];
type ClassImpact = ImpactPreview["teachers"][number]["classes"][number];
const MINUTES_PER_HOUR = 60;
const hours = (minutes: number): string =>
  `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(minutes / MINUTES_PER_HOUR)} h`;
const range = (from: string, through: string): string =>
  from === through
    ? formatDateOnlyBR(from)
    : `${formatDateOnlyBR(from)} a ${formatDateOnlyBR(through)}`;

export function ImpactOverview({ preview }: { preview: ImpactPreview }): ReactElement {
  const total = preview.sessions.length + preview.appointments.length + preview.visits.length;
  return (
    <section className={styles.overview}>
      <h3 id="calendar-review-start" tabIndex={-1}>
        {copyPt.whatChanges}
      </h3>
      {preview.periodChange ? (
        <div className={styles.dateChange}>
          <div>
            <span>{copyPt.currentPeriod}</span>
            <strong>
              {range(preview.periodChange.before.from, preview.periodChange.before.through)}
            </strong>
          </div>
          <ArrowRight aria-hidden="true" />
          <div>
            <span>{copyPt.newPeriod}</span>
            <strong>
              {range(preview.periodChange.after.from, preview.periodChange.after.through)}
            </strong>
          </div>
        </div>
      ) : (
        <p>{range(preview.from, preview.through)}</p>
      )}
      <p className={styles.consequence} data-destructive={total > 0}>
        <CalendarX2 aria-hidden="true" />
        <span>
          {total > 0 ? (
            <>
              <strong>
                {total}{" "}
                {total === 1
                  ? copyPt.futureActivityWillBeCancelled
                  : copyPt.futureActivitiesWillBeCancelled}
                .
              </strong>{" "}
              {copyPt.checkTheClassesBelow}
            </>
          ) : (
            copyPt.noFutureActivityWillBeCancelled
          )}
        </span>
      </p>
    </section>
  );
}

export function TeacherImpacts({ preview }: { preview: ImpactPreview }): ReactElement | null {
  if (preview.teachers.length === 0) return null;
  const classes = new Map(
    preview.teachers.flatMap((teacher) =>
      teacher.classes.map((row) => [row.classId, row] as const),
    ),
  );
  const risks = [...classes.values()].filter((row) => (row.deficitMinutes ?? 0) > 0);
  return (
    <section className={styles.teachers} aria-label={copyPt.classesAffectedByTeachers}>
      <div className={styles.sectionHeading}>
        <h3>{copyPt.affectedClasses}</h3>
        <span>
          {classes.size} {classes.size === 1 ? "turma" : "turmas"} · {preview.teachers.length}{" "}
          {preview.teachers.length === 1 ? "docente" : "docentes"}
        </span>
      </div>
      {risks.length > 0 && (
        <div className={styles.gradeRisk}>
          <TriangleAlert aria-hidden="true" />
          <div>
            <h4>
              {copyPt.classesThatMayNotCompleteTheGridWithSeparator} {risks.length}
            </h4>
            <p>{copyPt.newCalendarLoadAvailableBelowExpectedDifferenceSignaledClasses}</p>
          </div>
        </div>
      )}
      {preview.teachers.map((teacher, index) => (
        <details
          key={teacher.teacherId ?? "unassigned"}
          className={styles.teacherGroup}
          open={index === 0}
        >
          <summary className={styles.teacherHeading}>
            <UserRound aria-hidden="true" />
            <span className={styles.teacherName}>{teacher.name}</span>
            <span>
              {teacher.classes.length} {teacher.classes.length === 1 ? "turma" : "turmas"} ·{" "}
              {teacher.classes.reduce((total, row) => total + row.lessons, 0)}{" "}
              {copyPt.lessonsToCancel}
            </span>
            <ChevronDown aria-hidden="true" />
          </summary>
          <ul className={styles.classList}>
            {teacher.classes.map((row) => (
              <AffectedClass key={row.classId} row={row} />
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

const classKindLabels = {
  VIP: copyPt.vipClass,
  REGULAR: copyPt.regularClass,
  PERSONALIZED: copyPt.customClass,
};

function AffectedClass({ row }: { row: ClassImpact }): ReactElement {
  const risk = (row.deficitMinutes ?? 0) > 0;
  return (
    <li className={styles.classItem}>
      <div className={styles.classHeading}>
        <div>
          <Link href={`/turmas/${row.classId}?secao=planejamento`} className={styles.className}>
            {row.stageName ?? classKindLabels[row.scheduleType]}
          </Link>
          <p>
            {row.name} · {row.periodName}
          </p>
        </div>
        <span className={styles.lessonCount} data-cancelled={row.lessons > 0}>
          {row.lessons > 0
            ? `${row.lessons} ${row.lessons === 1 ? copyPt.lessonToCancel : copyPt.lessonsToCancel}`
            : copyPt.noLessonsToCancel}
        </span>
      </div>
      <p className={styles.affectedRange}>
        {copyPt.datesAffected} {range(row.from, row.through)}
      </p>
      {risk && (
        <p className={styles.deficit}>
          <TriangleAlert aria-hidden="true" />
          <span>
            {copyPt.remaining} {hours(row.deficitMinutes!)} {copyPt.toCompleteTheGridWithSeparator}{" "}
            {hours(row.availableMinutes)} {copyPt.availableFrom} {hours(row.requiredMinutes!)}{" "}
            {copyPt.plannedLabel}
          </span>
        </p>
      )}
      {row.planItems > 0 && (
        <p className={styles.planNote}>
          {row.planItems}{" "}
          {row.planItems === 1 ? copyPt.precisePlanningItem : copyPt.planningItemsNeed}{" "}
          {copyPt.newDate}
        </p>
      )}
      {row.requiredMinutes === null && (
        <p className={styles.planNote}>
          {copyPt.planWorkloadNotDefinedGridCompletionCouldNotEvaluated}
        </p>
      )}
    </li>
  );
}

export function OtherImpacts({ preview }: { preview: ImpactPreview }): ReactElement {
  const individualPlans = preview.plans.filter((row) => !row.classId);
  return (
    <>
      {(
        [
          [copyPt.services, preview.appointments],
          [copyPt.experimentalLessonsAndVisits, preview.visits],
        ] as const
      )
        .filter(([, rows]) => rows.length > 0)
        .map(([label, rows]) => (
          <details key={label} className={styles.otherImpact}>
            <summary>
              {label} {copyPt.cancelWithSeparator} {rows.length}
            </summary>
            <ul>
              {rows.map((row) => (
                <li key={row.id}>
                  {row.name} · {formatDateOnlyBR(row.date)} · {row.startTime}–{row.endTime}
                </li>
              ))}
            </ul>
          </details>
        ))}
      {individualPlans.length > 0 && (
        <p className={styles.planNote}>
          {individualPlans.length} {copyPt.individualPlanItemsAlsoNeedANewDate}
        </p>
      )}
      {preview.releasedDates.length > 0 && (
        <Alert>
          {preview.releasedDates.length}{" "}
          {copyPt.daysWillBeReleasedLessonsAlreadyBeAutomaticallyReactivated}
        </Alert>
      )}
    </>
  );
}
