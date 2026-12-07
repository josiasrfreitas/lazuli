import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildReviewRows,
  countMarks,
  type AttendanceReviewData,
  type AttendanceReviewStatus,
} from "../../src/features/student-attendance/attendance-review.js";
import { AttendanceCommitBar } from "../../src/features/student-attendance/attendance-commit.js";
import { ChamadaEntry } from "../../src/features/student-attendance/chamada-entry.js";
import { rosterSearchKey } from "../../src/features/student-attendance/roster-search.js";
import { pickNowLesson } from "../../src/features/class-records/teacher-now-lesson.js";
import type { ClassRecord } from "../../src/features/class-records/shared.js";

const MINUTES_PER_HOUR = 60;
type Entry = AttendanceReviewData["snapshot"]["entries"][number];
const entry = (enrollmentId: string, status: "PRESENT" | "ABSENT" = "ABSENT"): Entry => ({
  enrollmentId,
  studentId: `student-${enrollmentId}`,
  name: `Aluno ${enrollmentId}`,
  stage: "Connect 3",
  status,
});
const data = (version: number): AttendanceReviewData => ({
  session: { id: "session-1" },
  attendanceOnly: false,
  version,
  attendanceStamp: null,
  restriction: null,
  snapshot: { entries: [entry("a", "PRESENT"), entry("b"), entry("c")] },
});
const status: AttendanceReviewStatus = {
  confirmationRestriction: null,
  declarations: [
    {
      id: "declaration-a",
      enrollmentId: "a",
      submittedAt: new Date("2026-12-07T17:05:00Z"),
      format: "IN_PERSON",
    } as AttendanceReviewStatus["declarations"][number],
  ],
};

void describe("attendance review rows", () => {
  void it("marks declared students present and leaves the rest pending before the first confirmation", () => {
    const rows = buildReviewRows({ data: data(0), status, overrides: {}, confirmed: false });
    assert.deepEqual(
      rows.map((row) => [row.enrollmentId, row.mark, row.present]),
      [
        ["a", "present", true],
        ["b", "pending", false],
        ["c", "pending", false],
      ],
    );
    assert.deepEqual(countMarks(rows), { present: 1, absent: 0, pending: 2, total: 3 });
  });

  void it("lets the teacher's mark win over the declaration and the stored record", () => {
    const rows = buildReviewRows({
      data: data(0),
      status,
      overrides: Object.fromEntries([
        ["a", false],
        ["b", true],
      ]),
      confirmed: false,
    });
    assert.deepEqual(
      rows.map((row) => [row.mark, row.manual]),
      [
        ["absent", true],
        ["present", true],
        ["pending", false],
      ],
    );
  });

  void it("reads the stored record once the attendance is confirmed, with nothing pending", () => {
    const rows = buildReviewRows({ data: data(2), status, overrides: {}, confirmed: true });
    assert.deepEqual(countMarks(rows), { present: 1, absent: 2, pending: 0, total: 3 });
  });

  void it("searches names without accents or case", () => {
    assert.equal(rosterSearchKey("  Júlia Conceição "), "julia conceicao");
  });
});

void describe("attendance commit bar", () => {
  const tally = { present: 1, absent: 0, pending: 2, total: 3 };

  void it("counts unmarked students as absences and offers the single confirm action", () => {
    const markup = renderToStaticMarkup(
      <AttendanceCommitBar
        tally={tally}
        confirmed={false}
        dirty={false}
        saving={false}
        blocked={false}
        restriction={null}
      />,
    );
    assert.match(markup, /1 presente · 2 faltas/u);
    assert.match(markup, /2 sem marcação contam como falta/u);
    assert.match(markup, /type="submit"[^>]*>.*Confirmar chamada/u);
  });

  void it("shows the saved state without an idle button after confirmation", () => {
    const markup = renderToStaticMarkup(
      <AttendanceCommitBar
        tally={{ ...tally, absent: 2, pending: 0 }}
        confirmed
        dirty={false}
        saving={false}
        blocked={false}
        restriction={null}
      />,
    );
    assert.match(markup, /Chamada registrada/u);
    assert.doesNotMatch(markup, /type="submit"/u);
  });

  void it("offers to save adjustments and hides the action when the roster is locked", () => {
    const dirty = renderToStaticMarkup(
      <AttendanceCommitBar
        tally={tally}
        confirmed
        dirty
        saving={false}
        blocked={false}
        restriction={null}
      />,
    );
    assert.match(dirty, /Salvar ajustes/u);
    const locked = renderToStaticMarkup(
      <AttendanceCommitBar
        tally={tally}
        confirmed={false}
        dirty={false}
        saving={false}
        blocked
        restriction="A chamada desta aula está bloqueada."
      />,
    );
    assert.doesNotMatch(locked, /type="submit"/u);
  });
});

const record = (overrides: { version?: number; cancelled?: boolean }): ClassRecord =>
  ({
    version: overrides.version ?? 0,
    attendanceOnly: false,
    session: { id: "session-1", cancelled: overrides.cancelled ?? false, upcoming: false },
    snapshot: { entries: [entry("a", "PRESENT"), entry("b")] },
  }) as ClassRecord;

void describe("lesson dialog attendance entry", () => {
  void it("leads to the attendance page as the primary action before confirmation", () => {
    const markup = renderToStaticMarkup(<ChamadaEntry data={record({})} declarations={1} />);
    assert.match(markup, /href="\/professor\/agenda\/session-1\/chamada"/u);
    assert.match(markup, /Fazer chamada/u);
    assert.match(markup, /1 aluno confirmou/u);
  });

  void it("summarises a recorded attendance and hides itself for cancelled lessons", () => {
    const recorded = renderToStaticMarkup(
      <ChamadaEntry data={record({ version: 1 })} declarations={0} />,
    );
    assert.match(recorded, /1 presente · 1 falta/u);
    assert.match(recorded, /Ver chamada/u);
    assert.equal(
      renderToStaticMarkup(<ChamadaEntry data={record({ cancelled: true })} declarations={0} />),
      "",
    );
  });
});

type NowLesson = Parameters<typeof pickNowLesson>[0][number];
const lesson = (
  id: string,
  { start, end, state = "UPCOMING" }: { start: string; end: string; state?: string },
): NowLesson => ({ id, date: "2026-12-07", startTime: start, endTime: end, state }) as NowLesson;
const at = (time: string): number => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * MINUTES_PER_HOUR + minutes;
};

void describe("teacher agenda now strip", () => {
  const lessons = [
    lesson("cancelled", { start: "08:00", end: "09:00", state: "CANCELLED" }),
    lesson("morning", { start: "10:00", end: "11:30" }),
    lesson("evening", { start: "19:00", end: "20:30" }),
  ];

  void it("opens the current lesson fifteen minutes early and keeps it until it ends", () => {
    assert.deepEqual(
      pickNowLesson(lessons, { today: "2026-12-07", now: at("09:45") })?.lesson.id,
      "morning",
    );
    assert.equal(pickNowLesson(lessons, { today: "2026-12-07", now: at("11:29") })?.current, true);
  });

  void it("falls back to the next lesson of the day, skipping cancelled ones", () => {
    const next = pickNowLesson(lessons, { today: "2026-12-07", now: at("08:30") });
    assert.equal(next?.lesson.id, "morning");
    assert.equal(next?.current, false);
    assert.equal(pickNowLesson(lessons, { today: "2026-12-07", now: at("21:00") }), null);
    assert.equal(pickNowLesson(lessons, { today: "2026-12-08", now: at("10:00") }), null);
  });
});
