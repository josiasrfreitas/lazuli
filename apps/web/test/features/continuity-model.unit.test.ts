import assert from "node:assert/strict";
import { test } from "node:test";
import {
  continuityStep,
  contractSituation,
  askedAnswer,
  initialAnswer,
  moveInput,
  NO_CLASS,
  offeredClasses,
  returningStatus,
  targetStageId,
  type Continuity,
  type NextClass,
  type Study,
} from "../../src/features/continuity/continuity-model.js";
import { classLabel } from "../../src/features/continuity/continuity-action.js";
import { rateCents, rateFromCents } from "../../src/features/contracts/contract-late-terms.js";
import { dueOnOrAfter } from "../../src/features/contracts/contract-renewal-model.js";

const slots = [{ weekday: "MONDAY" as const, startTime: "18:00", endTime: "19:00" }];
/** Where the formation keeps what was agreed. */
const KEPT = {
  className: "Turma confirmada",
  placement: { id: "placement", semesterId: "next" },
};
const study: Study = {
  progressId: "00000000-0000-4000-8000-000000000001",
  enrollmentId: "enrollment",
  origin: {
    classId: "now",
    semesterStart: "2093-02-01",
    stageId: "one",
    nextStageId: "two",
    scheduleType: "REGULAR",
    format: "IN_PERSON",
    teacherId: "teacher",
    slots,
  },
  className: "Turma de teste",
  semesterId: "semester",
  semester: "2093.1",
  semesterEnd: "2093-06-30",
  teacher: "Docente de teste",
  stage: { id: "one", name: "Um" },
  nextStage: { id: "two", name: "Dois" },
  decision: null,
  academics: {
    gradeAverage: null,
    gradesIncomplete: true,
    grades: "INCOMPLETE",
    attendance: null,
    attendanceFlagged: false,
  },
  signals: [],
  proposal: null,
  move: null,
};
const room = (key: string, change: Partial<NextClass> = {}): NextClass => ({
  key,
  classId: key,
  planId: null,
  previousClassId: null,
  name: key,
  semesterStart: "2093-08-01",
  semesterEnd: "2093-12-15",
  semesterId: "next",
  semester: "2093.2",
  stageId: "two",
  stage: "Dois",
  full: false,
  scheduleType: "REGULAR",
  format: "IN_PERSON",
  teacherId: "teacher",
  teacher: "Docente de teste",
  slots,
  opensOn: "2093-08-01",
  capacity: 8,
  taken: 2,
  ...change,
});

void test("opens on the suggestion, but never changes stage inside the semester by itself", () => {
  assert.deepEqual(initialAnswer(study, [room("up")]), { kind: "ADVANCE", key: "up" });
  const now = room("up", { semesterStart: "2093-02-01" });
  assert.deepEqual(initialAnswer(study, [now]), { kind: "ADVANCE", key: NO_CLASS });
  assert.equal(initialAnswer({ ...study, decision: "APPROVED" }, [now]).key, "up");
  assert.equal(initialAnswer({ ...study, decision: "REPEAT" }, [room("up")]).kind, "REPEAT");
});

void test("opens on what the formation agreed, unless it was declined", () => {
  const proposal = {
    semester: "2093.2",
    kind: "REPEAT" as const,
    classKey: "again",
    confirmed: true,
    declined: false,
    ...KEPT,
  };
  const rooms = [room("up"), room("again", { stageId: "one" })];
  assert.deepEqual(initialAnswer({ ...study, proposal }, rooms), { kind: "REPEAT", key: "again" });
  assert.equal(
    initialAnswer({ ...study, proposal: { ...proposal, declined: true } }, rooms).key,
    "up",
  );
});

void test("offers the student's own personalized class for the next stage only", () => {
  const own: Study = { ...study, origin: { ...study.origin, scheduleType: "PERSONALIZED" } };
  const now = room("now", { scheduleType: "PERSONALIZED", stageId: null, stage: null });
  const keys = (kind: "ADVANCE" | "TRANSFER"): string[] =>
    offeredClasses(own, { kind, classes: [now] }).classes.map((item) => item.key);
  assert.deepEqual(keys("ADVANCE"), ["now"]);
  assert.deepEqual(keys("TRANSFER"), []);
  assert.equal(targetStageId(own, { kind: "ADVANCE", room: now }), "two");
});

void test("asks to renew only when the contract does not cover the next class", () => {
  const contract = { id: "a", startsOn: "2093-01-01", endsOn: "2093-06-30", renewable: true };
  const period = { today: "2093-05-10", from: "2093-08-01", through: "2093-12-15" };
  const ending = contractSituation([contract], period);
  assert.equal(ending.status, "MISSING");
  assert.equal(ending.renewedId, "a");
  const covering = contractSituation([{ ...contract, endsOn: "2093-12-31" }], period);
  assert.equal(covering.status, "COVERED");
  assert.equal(covering.materialId, "a");
  const renewed = contractSituation(
    [
      { id: "b", startsOn: "2093-07-01", endsOn: "2094-06-30", renewable: true },
      { ...contract, renewable: false },
    ],
    period,
  );
  assert.equal(renewed.status, "COVERED");
  assert.equal(renewed.materialId, "b");
  assert.deepEqual(
    [contractSituation([], period).renewable, contractSituation([], period).renewedId],
    [true, null],
  );
});

void test("sends a planned class by its plan and nothing when there is no class", () => {
  const planned = room("plan", { classId: null, planId: "plan" });
  assert.deepEqual(
    moveInput(study, { kind: "ADVANCE", room: planned, date: "2093-08-01" })?.target,
    { planId: "plan" },
  );
  assert.equal(moveInput(study, { kind: "ADVANCE", room: null, date: "" }), undefined);
});

void test("keeps percentages behind amounts in reais and the usual due day", () => {
  assert.equal(rateCents("8", 25_000), 2000);
  assert.equal(rateFromCents(2000, 25_000), "8");
  assert.equal(rateCents(rateFromCents(1000, 33_333), 33_333), 1000);
  assert.equal(dueOnOrAfter("2093-08-15", 10), "2093-09-10");
  assert.equal(dueOnOrAfter("2093-01-31", 31), "2093-01-31");
  assert.equal(dueOnOrAfter("2093-02-01", 31), "2093-02-28");
});

type Contract = NonNullable<Continuity["finance"]>["contracts"][number];
const contract = (endsOn: string): Contract => ({
  id: "a",
  startsOn: "2093-01-01",
  endsOn,
  renewable: true,
});

void test("is named after what is missing: the contract, or only the class", () => {
  const data = (finance: Continuity["finance"]): Continuity => ({
    student: { id: "student", fullName: "Aluna de teste", status: "ACTIVE" },
    today: "2093-05-10",
    studies: [study],
    entry: null,
    classes: [room("up")],
    ownedStageIds: [],
    finance,
  });
  const ending = data({ overdueCents: 0, contracts: [contract("2093-06-30")] });
  const covering = data({ overdueCents: 0, contracts: [contract("2093-12-31")] });
  assert.equal(continuityStep(ending, study), "RENEW");
  assert.equal(continuityStep(covering, study), "MOVE");
  const proposal = {
    semester: "2093.2",
    kind: "ADVANCE" as const,
    classKey: "up",
    confirmed: true,
    declined: false,
    ...KEPT,
  };
  assert.equal(continuityStep(covering, { ...study, proposal }), "REVIEW");
  assert.equal(continuityStep(ending, { ...study, proposal }), "RENEW");
  assert.equal(continuityStep(data({ overdueCents: 0, contracts: [] }), study), "REGISTER");
  assert.equal(continuityStep(data(null), study), "MOVE");
  // Away from the card, the button itself says where to and from when.
  assert.equal(classLabel(covering, study), "Passar para Dois em 01/08/2093");
  assert.equal(classLabel(covering, { ...study, proposal }), "Rever entrada em Dois");
  assert.equal(classLabel({ ...covering, classes: [] }, study), "Escolher turma");
});

void test("tells which situation ends by entering the class, and only when one does", () => {
  const as = (
    status: Continuity["student"]["status"],
    to: NextClass | null = room("up"),
  ): string | null =>
    returningStatus({ id: "student", fullName: "Aluna de teste", status }, { study, room: to });
  assert.equal(as("INACTIVE"), "Inativo");
  assert.equal(as("DROPPED"), "Desistente");
  assert.equal(as("ACTIVE"), null);
  assert.equal(as("INTAKE"), null);
  assert.equal(as("INACTIVE", null), null);
  assert.equal(as("INACTIVE", room("planned", { classId: null })), null);
  assert.equal(as("INACTIVE", room("same", { classId: "now" })), null);
});

void test("who came to change class sees the class already confirmed, and no other one", () => {
  const later = room("later", { stageId: "one", stage: "Um" });
  const agreed = (confirmed: boolean, kind: "TRANSFER" | "ADVANCE" = "TRANSFER"): Study => ({
    ...study,
    proposal: {
      semester: "2093.2",
      kind,
      classKey: "later",
      confirmed,
      declined: false,
      ...KEPT,
    },
  });
  const open = (row: Study): string => askedAnswer(row, { kind: "TRANSFER", classes: [later] }).key;
  assert.equal(open(agreed(true)), "later");
  assert.equal(open(agreed(false)), NO_CLASS);
  assert.equal(open(agreed(true, "ADVANCE")), NO_CLASS);
  assert.equal(open(study), NO_CLASS);
});
