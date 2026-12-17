import type { Prisma } from "@lazuli/db";
import { responsibleTeacherId, saoPauloDateOnly } from "@lazuli/domain";
import { isUnfinishedLesson } from "./lesson-time.js";
import { meetingsBetween, type TeacherMeeting } from "./schedule.js";

const ISO_DATE_LENGTH = 10;
const UPCOMING_LIMIT = 4;
/** Long enough to cross a holiday week; a longer recess has no next lesson to announce. */
const HORIZON_DAYS = 28;

export type NextLesson = Pick<
  TeacherMeeting,
  "classId" | "className" | "stageName" | "scheduleType" | "date" | "startTime" | "endTime"
> & { substituting: boolean };
export type NextLessons = {
  today: string;
  /** The next lessons whatever the class. */
  upcoming: NextLesson[];
  /** The first lesson ahead of each class this teacher will lead. */
  byClass: NextLesson[];
};

/** Lessons not finished yet that this teacher leads, coverage included. */
export async function teacherNextLessons(
  database: Prisma.TransactionClient,
  { teacherId, now }: { teacherId: string; now: Date },
): Promise<NextLessons> {
  const today = saoPauloDateOnly(now);
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + HORIZON_DAYS);
  const classes = await database.class.findMany({
    where: {
      deletedAt: null,
      OR: [
        { teacherId },
        { teacherAssignments: { some: { teacherId, supersededAt: null } } },
        { sessions: { some: { usualTeacherId: teacherId, date: { gte: new Date(today) } } } },
        {
          substitutions: {
            some: { teacherId, revokedAt: null, date: { gte: new Date(today), lte: end } },
          },
        },
      ],
    },
    select: { id: true },
  });
  if (classes.length === 0) return { today, upcoming: [], byClass: [] };
  const meetings = await meetingsBetween({
    database,
    from: today,
    through: end.toISOString().slice(0, ISO_DATE_LENGTH),
    now,
    classIds: classes.map((row) => row.id),
  });
  const ahead = meetings
    .filter((row) => responsibleTeacherId(row) === teacherId && isUnfinishedLesson(row, now))
    .map((row) => nextLesson(row, teacherId));
  const byClass = new Map<string, NextLesson>();
  for (const lesson of ahead) if (!byClass.has(lesson.classId)) byClass.set(lesson.classId, lesson);
  return { today, upcoming: ahead.slice(0, UPCOMING_LIMIT), byClass: [...byClass.values()] };
}

function nextLesson(row: TeacherMeeting, teacherId: string): NextLesson {
  return {
    classId: row.classId,
    className: row.className,
    stageName: row.stageName,
    scheduleType: row.scheduleType,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    substituting: row.substituteTeacherId === teacherId,
  };
}
