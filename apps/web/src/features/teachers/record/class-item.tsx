"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import { ChevronRight, ClipboardX, HeartPulse, TriangleAlert } from "lucide-react";
import { formatClassScheduleType } from "@lazuli/domain";
import { Badge, InlineSkeleton } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { classAlerts, hasNumbers, unconfirmedText, type ClassView } from "./class-model";
import { classTitle, decimal, percent, scheduleText, whole, type RecordClass } from "./format";
import styles from "./class-item.module.css";

const LOADING_ROWS = ["first", "second", "third", "fourth"];

/** One class, said by stage, days and time, never by its code. */
export function ClassIdentity({ row }: { row: RecordClass }): ReactElement {
  const title = classTitle(row);
  const type = formatClassScheduleType(row.scheduleType);
  return (
    <span className={styles.identity}>
      <span className={styles.title}>
        <strong title={row.stages.length > 1 ? row.stages.join(", ") : undefined}>{title}</strong>
        {row.scheduleType !== "REGULAR" && type !== title && (
          <Badge variant="neutral">{type}</Badge>
        )}
      </span>
      <small>{scheduleText(row.schedule) || copyPt.timetableNotSet}</small>
    </span>
  );
}

/** A number that asks for attention carries a mark and words, not only a colour. */
export function Reading({
  value,
  format,
  alert,
  label,
}: {
  value: number | null;
  format: (value: number) => string;
  alert?: string | undefined;
  label: string;
}): ReactElement {
  return (
    <span className={styles.reading} data-alert={alert ? true : undefined} title={alert}>
      <span className={styles.readingLabel}>{label} </span>
      {alert && <TriangleAlert aria-hidden="true" />}
      {value === null ? (
        <span className={styles.missing}>{copyPt.indicatorWithoutData}</span>
      ) : (
        format(value)
      )}
      {alert && <span className="sr-only">, {alert}</span>}
    </span>
  );
}

function Pending({ view }: { view: ClassView }): ReactElement {
  return (
    <span className={styles.pending}>
      {view.unconfirmed > 0 && (
        <span data-tone="warning">
          <ClipboardX aria-hidden="true" /> {unconfirmedText(view.unconfirmed)}
        </span>
      )}
      {view.toFollowUp > 0 && (
        <span>
          <HeartPulse aria-hidden="true" />
          {formatMessage(copyPt.formatToFollowUp, view.toFollowUp)}
        </span>
      )}
    </span>
  );
}

function Numbers({ row }: { row: RecordClass }): ReactElement {
  if (!hasNumbers(row))
    return <span className={styles.waiting}>{copyPt.numbersAfterTheFirstCall}</span>;
  const alerts = classAlerts(row);
  return (
    <span className={styles.numbers}>
      <Reading
        label={copyPt.analyticsScoreColumn}
        value={row.score}
        format={whole}
        alert={alerts.score}
      />
      <Reading label={copyPt.average} value={row.grades} format={decimal} alert={alerts.grades} />
      <Reading
        label={copyPt.absences}
        value={row.attendance.percent}
        format={percent}
        alert={alerts.absence}
      />
    </span>
  );
}

/** The aligned list. With no number in any class the three columns leave instead of repeating. */
export function ClassList({ views, back }: { views: ClassView[]; back: string }): ReactElement {
  const numbers = views.some(({ row }) => hasNumbers(row));
  return (
    <div className={styles.list}>
      <ClassListHeading numbers={numbers} />
      <ul className={motion.stagger}>
        {views.map((view) => (
          <li key={view.row.id}>
            <Link
              className={styles.row}
              data-numbers={numbers || undefined}
              href={`/turmas/${view.row.id}?voltar=${encodeURIComponent(back)}`}
            >
              <ClassIdentity row={view.row} />
              <span>{view.cohort}</span>
              <span>
                <span className={styles.inlineLabel}>{copyPt.nextLesson}: </span>
                {view.nextText}
              </span>
              <Pending view={view} />
              {numbers && <Numbers row={view.row} />}
              <ChevronRight aria-hidden="true" className={styles.chevron} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ClassListHeading({ numbers }: { numbers: boolean }): ReactElement {
  return (
    <div className={styles.heading} data-numbers={numbers || undefined} aria-hidden="true">
      <span>{copyPt.class}</span>
      <span>{copyPt.students}</span>
      <span>{copyPt.nextLesson}</span>
      <span>{copyPt.pending}</span>
      {numbers && (
        <span className={styles.numbers}>
          <span>{copyPt.analyticsScoreColumn}</span>
          <span>{copyPt.average}</span>
          <span>{copyPt.absences}</span>
        </span>
      )}
      <span />
    </div>
  );
}

/** The same columns and line boxes as a row. */
export function ClassListLoading(): ReactElement {
  return (
    <div className={styles.list} role="status" aria-busy="true" aria-label={copyPt.loadingClasses}>
      <ClassListHeading numbers />
      <ul>
        {LOADING_ROWS.map((key) => (
          <li key={key} className={styles.row} data-numbers>
            <span className={styles.identity}>
              <span className={styles.title}>
                <strong>
                  <InlineSkeleton className="w-28" />
                </strong>
              </span>
              <small>
                <InlineSkeleton className="w-44 max-w-full" />
              </small>
            </span>
            <InlineSkeleton className="w-16" />
            <InlineSkeleton className="w-24" />
            <InlineSkeleton className="w-32" />
            <span className={styles.numbers}>
              <InlineSkeleton className="w-8" />
              <InlineSkeleton className="w-8" />
              <InlineSkeleton className="w-8" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
