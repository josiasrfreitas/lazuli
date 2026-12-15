import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@lazuli/db/prisma";
import { missingGrades, teacherAttention } from "../../src/teachers/metrics-attention.js";
import type { MetricGroup, TeacherMetricsSummary } from "../../src/teachers/metrics-types.js";

const TODAY = new Date("2026-12-15");
type Enrollment = MetricGroup["enrollments"][number];
type Phase = NonNullable<
  Enrollment["progressRecords"][number]["assessment"]
>["grades"][number]["phase"];

function enrollment(
  studentId: string,
  input: { phases: Phase[] } & Partial<Enrollment["progressRecords"][number]>,
): Enrollment {
  const { phases, ...progress } = input;
  return {
    id: `enrollment-${studentId}`,
    classId: "class",
    studentId,
    student: { fullName: studentId },
    entryDate: new Date("2026-08-01"),
    exitDate: null,
    progressRecords: [
      {
        stage: { id: "book", name: "Book" },
        startDate: new Date("2026-08-01"),
        endDate: null,
        assessment: {
          id: `assessment-${studentId}`,
          deletedAt: null,
          grades: phases.map((phase) => ({
            id: `${studentId}-${phase}`,
            phase,
            score: new Prisma.Decimal(80),
            competence: "ORAL",
            assessedOn: new Date("2026-10-01"),
          })),
        },
        ...progress,
      },
    ],
  };
}
function group(enrollments: Enrollment[]): MetricGroup {
  const teacher = { id: "teacher", name: "Teacher", teacherProfile: null };
  return {
    id: "class",
    teacherId: teacher.id,
    teacher,
    teacherAssignments: [],
    scheduleType: "REGULAR",
    portalClassName: "Class",
    sharedStage: null,
    scheduleSlots: [],
    semester: {
      startDate: new Date("2026-08-01"),
      endDate: new Date("2026-12-20"),
      name: "Semester",
    },
    enrollments,
  };
}

void describe("missingGrades", () => {
  void it("names only students behind classmates, phase by phase", () => {
    const result = missingGrades(
      [
        group([
          enrollment("ana", { phases: ["BLOCK_ONE", "BLOCK_TWO"] }),
          enrollment("bia", { phases: ["BLOCK_ONE"] }),
          enrollment("caio", { phases: [] }),
        ]),
      ],
      TODAY,
    );
    assert.deepEqual(result, [
      {
        classId: "class",
        stageId: "book",
        stageName: "Book",
        phase: "BLOCK_ONE",
        studentIds: ["caio"],
      },
      {
        classId: "class",
        stageId: "book",
        stageName: "Book",
        phase: "BLOCK_TWO",
        studentIds: ["bia", "caio"],
      },
    ]);
  });
  void it("stays silent when nobody has the grade yet and never asks for a recovery", () => {
    assert.deepEqual(
      missingGrades(
        [group([enrollment("ana", { phases: [] }), enrollment("bia", { phases: [] })])],
        TODAY,
      ),
      [],
    );
    assert.deepEqual(
      missingGrades(
        [
          group([
            enrollment("ana", { phases: ["BLOCK_ONE", "RECOVERY"] }),
            enrollment("bia", { phases: ["BLOCK_ONE"] }),
          ]),
        ],
        TODAY,
      ),
      [],
    );
  });
  void it("compares students only within the same current book", () => {
    const stage = { id: "other", name: "Other" };
    assert.deepEqual(
      missingGrades(
        [
          group([
            enrollment("ana", { phases: ["BLOCK_ONE"] }),
            enrollment("bia", { phases: [], stage }),
            enrollment("caio", { phases: [], endDate: TODAY }),
          ]),
        ],
        TODAY,
      ),
      [],
    );
  });
});

type Summary = Pick<TeacherMetricsSummary, "classes" | "students" | "occurrences">;
const absence: Summary["students"][number]["attendance"] = {
  heldMinutes: 0,
  absentMinutes: 0,
  compensatedMinutes: 0,
  missingRows: 0,
  due: 0,
  confirmed: 0,
  percent: null,
  remainingPercent: null,
};
const student = ({
  id,
  score,
  level,
}: {
  id: string;
  score: number | null;
  level: Summary["students"][number]["level"];
}): Summary["students"][number] => ({
  id,
  name: id,
  score,
  level,
  healthGradeCount: 0,
  healthHeldSessions: 0,
  availableIndicators: 0,
  grades: null,
  gradeCount: 0,
  attendance: absence,
  occurrences: 0,
  pending: 0,
});
const occurrence = ({
  id,
  status,
  accompanied,
}: {
  id: string;
  status: Summary["occurrences"][number]["status"];
  accompanied: boolean;
}): Summary["occurrences"][number] => ({
  id,
  studentId: "bia",
  name: "bia",
  title: id,
  summary: "",
  initialResponse: null,
  category: "BEHAVIOR",
  recordedBy: "",
  outsideClass: false,
  status,
  date: null,
  accompanied,
});
const lesson = ({
  sessionId,
  date,
  confirmed,
}: {
  sessionId: string;
  date: string;
  confirmed: boolean;
}): Summary["classes"][number]["lessons"][number] => ({
  sessionId,
  date,
  confirmed,
  marked: 0,
  absent: 0,
  startTime: "14:00",
  endTime: "15:00",
});
const classRow = ({
  id,
  studentIds,
  lessons,
}: Pick<
  Summary["classes"][number],
  "id" | "studentIds" | "lessons"
>): Summary["classes"][number] => ({
  id,
  name: id,
  scheduleType: "REGULAR",
  stages: [],
  schedule: [],
  studentCount: studentIds.length,
  studentIds,
  score: null,
  grades: null,
  attendance: absence,
  calls: { due: 0, confirmed: 0 },
  lessons,
  presence: { average: null, students: [] },
  calendar: { elapsed: 0, total: 0, endsOn: null },
  phases: [],
});

void it("gathers what waits for someone and leaves out what is settled or unknown", () => {
  const result = teacherAttention(
    {
      classes: [
        classRow({
          id: "late",
          studentIds: ["ana", "bia"],
          lessons: [
            lesson({ sessionId: "s1", date: "2026-12-01", confirmed: false }),
            lesson({ sessionId: "s2", date: "2026-12-03", confirmed: true }),
          ],
        }),
        classRow({
          id: "settled",
          studentIds: ["bia", "caio", "davi"],
          lessons: [lesson({ sessionId: "s3", date: "2026-12-02", confirmed: true })],
        }),
      ],
      students: [
        student({ id: "ana", score: 72, level: "ATTENTION" }),
        student({ id: "bia", score: 41, level: "PRIORITY" }),
        student({ id: "caio", score: 95, level: "HEALTHY" }),
        student({ id: "davi", score: null, level: "INSUFFICIENT_DATA" }),
      ],
      occurrences: [
        occurrence({ id: "open", status: "OPEN", accompanied: false }),
        occurrence({ id: "following", status: "FOLLOWING_UP", accompanied: true }),
        occurrence({ id: "closed", status: "CLOSED", accompanied: false }),
      ],
    },
    [],
  );
  assert.deepEqual(result, {
    calls: [{ classId: "late", lessons: [{ sessionId: "s1", date: "2026-12-01" }] }],
    students: [
      { id: "bia", classIds: ["late", "settled"], score: 41, level: "PRIORITY", unaccompanied: 1 },
      { id: "ana", classIds: ["late"], score: 72, level: "ATTENTION", unaccompanied: 0 },
    ],
    occurrenceIds: ["open"],
    missingGrades: [],
  });
});
