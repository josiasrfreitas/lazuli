"use client";

import type { RouterOutputs } from "@lazuli/api";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { inAgeOrder } from "../age-order";
import { Block, Figure, type Placed, type ShapedMeta } from "./block";
import { CountChart } from "./charts/count-chart";
import { RankBars } from "./charts/rank-bars";
import { dayMonth, people, share } from "./format";
import { unsettled } from "./money-blocks";
import { enoughRecords, sumOf, weeklyPresence } from "./people-model";
import { readOf } from "./use-money";

/*
 * Sala de aula: lessons whose attendance nobody took, then attendance and grades. Those two draw
 * only when at least half of the students have a record; before that one line says what is missing.
 */

const LESSONS: ShapedMeta = {
  id: "aulas-sem-chamada",
  title: copyPt.blocksUnmarkedLessons,
  caption: copyPt.blocksUnmarkedLessonsCaption,
  shape: {
    figures: [
      { value: 1, label: 20 },
      { value: 1, label: 24 },
    ],
    body: { kind: "bars", rows: 1 },
  },
};
const PRESENCE: ShapedMeta = {
  id: "presenca",
  title: copyPt.attendance3,
  caption: copyPt.blocksPresenceCaption,
  shape: {
    figures: [{ value: 3, label: 23, detail: copyPt.blocksStudentsCovered }],
    body: { kind: "plot" },
  },
};
const GRADES: ShapedMeta = {
  id: "notas",
  title: copyPt.grades,
  caption: copyPt.blocksGradesCaption,
  shape: {
    figures: [{ value: 4, label: 19, detail: copyPt.blocksStudentsCovered }],
    body: { kind: "bars", rows: 3 },
  },
};
const CLASS_ROWS = 12;
const TOP_GRADE = 100;
const grade = (value: number): string =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const YEAR_DIGITS = 4;

/** Held lessons of the year without a confirmed attendance, the classes with most of them first. */
export function useUnmarkedLessonsBlock(today: string): Placed {
  const year = Number(today.slice(0, YEAR_DIGITS));
  const query = trpc.dashboard.teachingActivity.useQuery({ year });
  if (!query.data) return unsettled(LESSONS, readOf(query));
  const classes = query.data.filter((row) => row.pending > 0);
  const pending = sumOf(classes, (row) => row.pending);
  if (pending === 0)
    return {
      id: LESSONS.id,
      quiet: {
        id: LESSONS.id,
        text: copyPt.blocksEveryLessonMarked,
        action: copyPt.blocksOpenLessons,
        href: "/aulas",
      },
    };
  return {
    id: LESSONS.id,
    card: (
      <Block
        busy={query.isPlaceholderData}
        figures={
          <>
            <Figure
              format={people}
              label={formatMessage(copyPt.blocksLessonsIn, year)}
              lead
              value={pending}
            />
            <Figure format={people} label={copyPt.blocksClassesWithThem} value={classes.length} />
          </>
        }
        href="/aulas"
        meta={LESSONS}
      >
        <RankBars
          flow="columns"
          label={LESSONS.title}
          rows={classes.slice(0, CLASS_ROWS).map((row) => ({
            key: row.id,
            label: row.modelLabel,
            size: row.pending,
            value: people(row.pending),
            tone: "received",
            href: `/turmas/${row.id}?secao=aulas`,
          }))}
        />
      </Block>
    ),
  };
}

/** Attendance by week and grades by age band, in the semester running or the last one held. */
export function useClassroomRecords(): { presence: Placed; grades: Placed } {
  const periods = trpc.dashboard.pedagogicalPeriods.useQuery();
  const semester = periods.data?.periods[0];
  const query = trpc.dashboard.pedagogicalIndicators.useQuery(
    { periodId: semester?.id ?? "", group: "age" },
    { enabled: Boolean(semester) },
  );
  if (periods.data && !semester) return { presence: null, grades: null };
  if (!query.data || !semester) {
    const read = periods.isError ? readOf(periods) : readOf(query);
    const waiting = { ...read, data: undefined };
    return { presence: unsettled(PRESENCE, waiting), grades: unsettled(GRADES, waiting) };
  }
  return recordBlocks(query.data, { semester: semester.period, busy: query.isPlaceholderData });
}

type Records = RouterOutputs["dashboard"]["pedagogicalIndicators"];

/** Each drawing where enough students have records; otherwise one line saying what is missing. */
function recordBlocks(
  { groups, weekly }: Records,
  read: { semester: string; busy: boolean },
): { presence: Placed; grades: Placed } {
  const base = sumOf(groups, (row) => row.base);
  const marked = sumOf(groups, (row) => row.attendance.covered);
  const graded = sumOf(groups, (row) => row.grades.covered);
  const common = { ...read, base };
  return {
    presence: enoughRecords({ covered: marked, base })
      ? presenceBlock({ ...common, weekly, marked })
      : missing(PRESENCE.id, {
          text: formatMessage(copyPt.blocksPresenceMissing, marked, base),
          action: copyPt.blocksOpenLessons,
          href: "/aulas",
        }),
    grades: enoughRecords({ covered: graded, base })
      ? gradesBlock({ ...common, groups, graded })
      : missing(GRADES.id, {
          text: formatMessage(copyPt.blocksGradesMissing, graded, base),
          action: copyPt.openAssessments,
          href: "/avaliacoes",
        }),
  };
}

/** What is missing before the drawing can say anything, with the way to the records. */
function missing(id: string, line: { text: string; action: string; href: string }): Placed {
  return { id, quiet: { id, ...line } };
}

type Common = { semester: string; busy: boolean; base: number };
type Week = Parameters<typeof weeklyPresence>[0][number];

function presenceBlock({
  weekly,
  semester,
  busy,
  marked,
  base,
}: Common & { weekly: readonly Week[]; marked: number }): Placed {
  const weeks = weeklyPresence(weekly);
  const marks = sumOf(weeks, (row) => row.marked);
  return {
    id: PRESENCE.id,
    card: (
      <Block
        busy={busy}
        figures={
          <Figure
            detail={formatMessage(copyPt.blocksStudentsCovered, marked, base)}
            format={share}
            label={formatMessage(copyPt.blocksPresenceIn, semester)}
            lead
            value={sumOf(weeks, (row) => row.present) / Math.max(marks, 1)}
          />
        }
        meta={PRESENCE}
      >
        <CountChart
          format={share}
          label={PRESENCE.title}
          max={1}
          period={copyPt.week}
          rows={weeks.map((row) => ({
            key: row.week,
            name: formatMessage(copyPt.formatWeekOf, dayMonth(row.week)),
            closed: row.share,
            partial: null,
            detail: formatMessage(copyPt.blocksMarksInWeek, row.marked),
          }))}
          tick={dayMonth}
          value={copyPt.attendance3}
        />
      </Block>
    ),
  };
}

type Grades = {
  id: string;
  label: string;
  base: number;
  grades: { value: number | null; covered: number };
};

function gradesBlock({
  groups,
  semester,
  busy,
  graded,
  base,
}: Common & { groups: readonly Grades[]; graded: number }): Placed {
  const rows = inAgeOrder(groups).flatMap((row) =>
    row.grades.value === null ? [] : [{ ...row, value: row.grades.value }],
  );
  const mean = sumOf(rows, (row) => row.value * row.grades.covered) / Math.max(graded, 1);
  return {
    id: GRADES.id,
    card: (
      <Block
        busy={busy}
        figures={
          <Figure
            detail={formatMessage(copyPt.blocksStudentsCovered, graded, base)}
            format={grade}
            label={formatMessage(copyPt.blocksGradesIn, semester)}
            lead
            value={mean}
          />
        }
        href="/avaliacoes"
        meta={GRADES}
      >
        <RankBars
          label={GRADES.title}
          max={TOP_GRADE}
          rows={rows.map((row) => ({
            key: row.id,
            label: row.label,
            size: row.value,
            value: grade(row.value),
            tone: "received",
          }))}
        />
      </Block>
    ),
  };
}
