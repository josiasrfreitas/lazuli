"use client";
import type { ReactElement, ReactNode } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { CalendarCheck } from "lucide-react";
import {
  InlineSkeleton,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  cn,
  useArrival,
} from "@lazuli/ui";
import { CardEmpty, CardFrame, Stat } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import { Meter } from "~/features/analytics/meter";
import { formatAttendancePercent } from "~/lib/format";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import { recordCard } from "./card-meta";
import { StatLoading } from "./loading-parts";
import { monthName } from "./stage-model";
import styles from "./pedagogy-cards.module.css";

export type StageCardsData = RouterOutputs["students"]["pedagogyCards"]["stages"][number];
type Attendance = StageCardsData["attendance"];
type Lesson = Attendance["lessons"][number];

const MIN_ATTENDANCE = 0.75;
/** Up to this many months fit one column; more go side by side, so the card keeps its height. */
const MONTHS_PER_COLUMN = 3;
const STATE_LABELS: Record<Lesson["state"], string> = {
  PRESENT: copyPt.present,
  ABSENT: copyPt.lessonMissed,
  COMPENSATED: copyPt.lessonMissedAndMadeUp,
  UNRECORDED: copyPt.lessonWithoutMark,
};
const count = (value: number): string => String(Math.round(value));
const dayMonth = (date: string): string => date.split("-").slice(1).toReversed().join("/");

export function AttendanceCard({
  id,
  stage,
  failure,
  footer,
}: {
  id: string;
  stage: StageCardsData | undefined;
  failure?: ReactNode;
  footer: ReactNode;
}): ReactElement {
  return (
    <CardFrame
      card={recordCard(`attendance-${id}`, {
        title: copyPt.isTheStudentAttending,
        description: copyPt.confirmedAttendanceOfTheStage,
      })}
      period={stage?.stage ?? null}
      footer={footer}
    >
      <div className={styles.tall} aria-busy={!stage && !failure}>
        {failure ?? <AttendanceBody attendance={stage?.attendance} />}
      </div>
    </CardFrame>
  );
}

function AttendanceBody({ attendance }: { attendance: Attendance | undefined }): ReactElement {
  if (attendance?.lessons.length === 0)
    return (
      <CardEmpty
        icon={<CalendarCheck aria-hidden="true" />}
        title={copyPt.noLessonYet}
        description={copyPt.attendanceAppearsAfterTheFirstRollCall}
      />
    );
  return (
    <>
      <dl className={cards.stats}>
        {attendance ? (
          <AttendanceStats attendance={attendance} />
        ) : (
          <>
            <StatLoading lead detail label={copyPt.attendance} />
            <StatLoading label={copyPt.attendanceRecords2} />
            <StatLoading label={copyPt.absences} />
          </>
        )}
      </dl>
      <Lessons lessons={attendance?.lessons} />
      <Months months={attendance?.months} />
    </>
  );
}

function AttendanceStats({
  attendance: { progress, lessons },
}: {
  attendance: Attendance;
}): ReactElement {
  const having = (state: Lesson["state"]): number =>
    lessons.filter((lesson) => lesson.state === state).length;
  const rate = progress.percent ?? 0;
  const low = rate < MIN_ATTENDANCE;
  const madeUp = having("COMPENSATED");
  return (
    <>
      <Stat
        lead
        label={copyPt.attendance}
        value={rate}
        format={formatAttendancePercent}
        detail={
          <span className={styles.detail} data-alert={low || undefined}>
            {low ? copyPt.belowTheMinimumOf75 : copyPt.minimumOf75}
          </span>
        }
      />
      <Stat
        label={copyPt.attendanceRecords2}
        value={having("PRESENT")}
        format={(value) => formatMessage(copyPt.formatCountOf, count(value), lessons.length)}
      />
      <Stat
        label={copyPt.absences}
        value={having("ABSENT")}
        format={count}
        detail={madeUp > 0 ? madeUpText(madeUp) : undefined}
      />
    </>
  );
}

function madeUpText(count: number): string {
  return count === 1 ? copyPt.oneMoreMadeUp : formatMessage(copyPt.formatMoreMadeUp, count);
}

/** Each lesson is a mark: shape and height carry the state, not only the colour. */
function Lessons({ lessons }: { lessons: Lesson[] | undefined }): ReactElement {
  const arrival = useArrival(Boolean(lessons));
  const first = lessons?.[0];
  const last = lessons?.at(-1);
  return (
    <div>
      {lessons ? (
        <TooltipProvider delay={100}>
          <ol className={cn(styles.strip, arrival)} aria-label={copyPt.lessonsOldestToLatest}>
            {lessons.map((lesson) => (
              <li key={lesson.id}>
                <Tooltip>
                  <TooltipTrigger
                    render={<span role="img" className={styles.lesson} />}
                    data-state={lesson.state}
                    aria-label={`${dayMonth(lesson.date)}: ${STATE_LABELS[lesson.state]}`}
                  />
                  <TooltipContent>
                    {dayMonth(lesson.date)} · {STATE_LABELS[lesson.state]}
                  </TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ol>
        </TooltipProvider>
      ) : (
        <div className={styles.strip}>
          <InlineSkeleton shape="block" className="h-full w-full" />
        </div>
      )}
      <p className={styles.stripEnds}>
        {first ? (
          <span className={arrival}>{dayMonth(first.date)}</span>
        ) : (
          <InlineSkeleton className="w-9" />
        )}
        <span className={styles.stripKey} aria-hidden="true">
          <i data-state="PRESENT" /> {copyPt.present} <i data-state="COMPENSATED" />{" "}
          {copyPt.lessonMadeUp} <i data-state="ABSENT" /> {copyPt.absence}
        </span>
        {last ? (
          <span className={arrival}>{dayMonth(last.date)}</span>
        ) : (
          <InlineSkeleton className="w-9" />
        )}
      </p>
    </div>
  );
}

function Months({ months }: { months: Attendance["months"] | undefined }): ReactElement {
  const arrival = useArrival(Boolean(months));
  if (!months)
    return (
      <ul className={styles.months} aria-hidden="true">
        {Array.from({ length: MONTHS_PER_COLUMN }, (_value, row) => (
          <li key={row}>
            <span>
              <InlineSkeleton className="w-16" />
            </span>
            <Meter value={null} />
            <strong>
              <InlineSkeleton className="w-8" />
            </strong>
            <small>
              <InlineSkeleton className="w-10" />
            </small>
          </li>
        ))}
      </ul>
    );
  return (
    <ul
      className={styles.months}
      data-columns={months.length > MONTHS_PER_COLUMN ? "2" : undefined}
      aria-label={copyPt.attendanceByMonth}
    >
      {months.map(({ month, percent, heldSessions }) => (
        <li key={month}>
          <span className={arrival}>{monthName(month)}</span>
          <Meter value={percent} tone={(percent ?? 1) < MIN_ATTENDANCE ? "danger" : "info"} />
          <strong className={arrival}>{formatAttendancePercent(percent)}</strong>
          <small className={arrival}>
            {heldSessions === 1
              ? copyPt.oneLessonHeld
              : formatMessage(copyPt.formatLessonsHeld, heldSessions)}
          </small>
        </li>
      ))}
    </ul>
  );
}
