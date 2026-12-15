"use client";
import type { ReactElement } from "react";
import Link from "next/link";
import type { RouterOutputs } from "@lazuli/api";
import { formatClassScheduleType } from "@lazuli/domain";
import { Badge, Button, InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import { cohortText, lessonMoment, type NextLesson, type Read, type TeacherRecord } from "./format";
import { PanelError, RecordPanel } from "./panel";
import styles from "./panel.module.css";

type NextLessonsData = RouterOutputs["teachers"]["nextLessons"];
const LOADING_ROWS = ["first", "second", "third", "fourth"];

/** The next lessons this teacher leads, coverage included. */
export function NextLessons({
  read,
  record,
  back,
  onWeek,
}: {
  read: Read<NextLessonsData>;
  /** Says who is in each class once it arrives; a covered class is not in it. */
  record: TeacherRecord | undefined;
  back: string;
  onWeek: () => void;
}): ReactElement {
  return (
    <RecordPanel
      title={copyPt.nextLessons}
      busy={!read.data && !read.isError}
      aside={
        <Button size="inline" variant="link" onClick={onWeek}>
          {copyPt.viewWeek}
        </Button>
      }
    >
      <NextLessonsBody read={read} record={record} back={back} />
    </RecordPanel>
  );
}

function NextLessonsBody({
  read,
  record,
  back,
}: {
  read: Read<NextLessonsData>;
  record: TeacherRecord | undefined;
  back: string;
}): ReactElement {
  const { data } = read;
  if (!data)
    return read.isError ? (
      <PanelError message={copyPt.couldNotLoadTheNextLessons} retry={read.refetch} />
    ) : (
      <NextLessonsLoading />
    );
  if (data.upcoming.length === 0)
    return <p className={cn(styles.quiet, motion.enter)}>{copyPt.noLessonInTheNextFourWeeks}</p>;
  return (
    <ul className={cn(styles.list, styles.lessons, motion.stagger)}>
      {data.upcoming.map((lesson) => (
        <LessonRow
          key={`${lesson.classId}-${lesson.date}-${lesson.startTime}`}
          lesson={lesson}
          today={data.today}
          record={record}
          back={back}
        />
      ))}
    </ul>
  );
}

function LessonRow({
  lesson,
  today,
  record,
  back,
}: {
  lesson: NextLesson;
  today: string;
  record: TeacherRecord | undefined;
  back: string;
}): ReactElement {
  const row = record?.classes.find(({ id }) => id === lesson.classId);
  const type = formatClassScheduleType(lesson.scheduleType);
  return (
    <li>
      <time dateTime={`${lesson.date}T${lesson.startTime}`}>{lessonMoment(lesson, today)}</time>
      <Link href={`/turmas/${lesson.classId}?voltar=${encodeURIComponent(back)}`}>
        {lesson.stageName ?? type}
      </Link>
      {lesson.substituting && <Badge variant="info">{copyPt.substitutionOfTeacher}</Badge>}
      {!lesson.substituting && row && <small>{cohortText(row, record?.students ?? [])}</small>}
    </li>
  );
}

function NextLessonsLoading(): ReactElement {
  return (
    <ul className={cn(styles.list, styles.lessons)} aria-label={copyPt.loadingNextLessons}>
      {LOADING_ROWS.map((key) => (
        <li key={key}>
          <InlineSkeleton className="w-24" />
          <InlineSkeleton className="w-28" />
          <InlineSkeleton className="w-16" />
        </li>
      ))}
    </ul>
  );
}
