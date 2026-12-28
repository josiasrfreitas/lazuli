import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db, type Prisma } from "@lazuli/db";
import { lockRegistrations } from "@lazuli/db/registrations";
import type { StudentLedger } from "@lazuli/validators";
import { SESSIONS_GENERATE_WORKFLOW } from "@lazuli/job-contracts";
import { emptySchool, NOW, type School } from "../support/registration-backfill.js";
import { asFromScratch, savedOf } from "../support/registration-checks.js";

const LONG: [string, string] = ["2026-01-01", "2027-12-31"];
let school: School;
let staff: StaffUser;
let stageId: string;
let semesterId: string;
type Service = ReturnType<typeof createCaller>;
const as = (): Service =>
  createCaller({
    db: school.database,
    staffUser: staff,
    now: NOW,
    sessionGenerationQueue: {
      enqueueSessionsGenerate: (payload) =>
        Promise.resolve({ workflowName: SESSIONS_GENERATE_WORKFLOW, jobId: "job", payload }),
    },
  });

before(async () => {
  school = await emptySchool();
  const { database } = school;
  const user = await database.user.create({
    data: { id: randomUUID(), email: "staff@example.org", name: "Equipe", role: "ADMIN" },
  });
  staff = { id: user.id, role: "ADMIN", name: user.name, email: user.email, isEnabled: true };
  const stage = await database.stage.findFirstOrThrow();
  stageId = stage.id;
  const next = await database.period.create({
    data: { name: "2027.1", startDate: new Date("2027-01-01"), endDate: new Date("2027-06-30") },
  });
  semesterId = next.id;
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

async function plannedClass(): Promise<string> {
  const teacher = await school.database.user.create({
    data: {
      id: randomUUID(),
      email: `${randomUUID()}@example.org`,
      name: "Docente",
      role: "TEACHER",
      isEnabled: true,
    },
  });
  const plan = await as().semesterOrganization.savePlan({
    semesterId,
    scheduleType: "PERSONALIZED",
    format: "IN_PERSON",
    sharedStageId: null,
    teacherId: teacher.id,
    slots: [{ weekday: "MONDAY", startTime: "14:00", endTime: "15:00" }],
  });
  return plan.id;
}
/** A place proposed for the next semester, in a planned class of its own. */
async function proposal(
  studentId: string,
  enrollmentId: string,
): Promise<{ id: string; planId: string }> {
  const progress = await school.database.pedagogicalProgress.findFirstOrThrow({
    where: { enrollmentId },
  });
  const planId = await plannedClass();
  const { id } = await as().semesterOrganization.savePlacement({
    semesterId,
    studentId,
    planId,
    stageId,
    sourceProgressId: progress.id,
    mode: "CONTINUE",
  });
  return { id, planId };
}
type Placement = Prisma.SemesterPlacementGetPayload<{ include: { revisions: true } }>;
const placementOf = (id: string): Promise<Placement> =>
  school.database.semesterPlacement.findUniqueOrThrow({
    where: { id },
    include: { revisions: { orderBy: { version: "desc" }, take: 1 } },
  });
const seen = async (id: string): Promise<boolean> => {
  const board = await as().semesterOrganization.detail({ semesterId });
  return board.placements.find((row) => row.id === id)!.exitRiskActive;
};
const lastRisk = ({ revisions }: Placement): boolean | undefined =>
  (revisions[0]!.snapshot as { exitRiskActive?: boolean }).exitRiskActive;
const raise = async (id: string): Promise<void> => {
  await as().semesterOrganization.recordCase({
    id,
    semesterId,
    eventId: randomUUID(),
    kind: "RISK",
    riskReason: "FINANCIAL",
    narrative: "Falou em parar.",
  });
};
const resolve = async (id: string): Promise<void> => {
  const { version } = await placementOf(id);
  await as().semesterOrganization.recordCase({
    id,
    semesterId,
    eventId: randomUUID(),
    version,
    kind: "REVIEW",
    reassessment: "RESOLVED",
    narrative: "Vai continuar.",
  });
};
const risks = async (studentId: string): Promise<boolean[]> => {
  const { registrations } = await savedOf(school, studentId);
  return registrations.map((row) => row.risk);
};
const publish = async ({ id, planId }: { id: string; planId: string }): Promise<void> => {
  const { version } = await placementOf(id);
  const plan = await school.database.semesterClassPlan.findUniqueOrThrow({ where: { id: planId } });
  await as().semesterOrganization.publish({
    planId,
    version: plan.version,
    placements: [{ id, version }],
  });
};
const withStay = async (term?: [string, string]): Promise<{ student: string; stay: string }> => {
  const student = await school.student();
  if (term) await school.contract(student, { term });
  return { student, stay: await school.stay(student, { entry: "2026-07-05", half: 2 }) };
};

void describe("the class formation and the registration", () => {
  for (const term of [LONG, undefined])
    void it(`publishes and withdraws ${term ? "under a contract" : "without a contract"}`, async () => {
      const { student, stay } = await withStay(term);
      school.script("--write");
      const place = await proposal(student, stay);
      await publish(place);
      const published = await asFromScratch(school, student);
      assert.equal(published.links.length, 2);
      assert.equal(published.registrations.length, term ? 1 : 2);
      const { version } = await placementOf(place.id);
      await as().semesterOrganization.withdraw({ id: place.id, version, reason: "Outra turma" });
      const withdrawn = await asFromScratch(school, student);
      assert.equal(withdrawn.links.length, 1);
      assert.equal(withdrawn.registrations.length, 1);
    });

  void it("publishes for a registration that was already waiting for its class", async () => {
    const { student, stay } = await withStay(["2026-01-01", "2026-12-31"]);
    const waiting = await school.database.registration.create({
      data: {
        studentId: student,
        startsOn: new Date("2027-01-01"),
        endsOn: new Date("2027-06-30"),
        createdById: staff.id,
      },
    });
    await publish(await proposal(student, stay));
    const { registrations, links } = await savedOf(school, student);
    assert.equal(registrations.length, 2);
    assert.equal(links.filter((link) => link.registrationId === waiting.id).length, 1);
    const page = await school.page(student);
    assert.equal(page.enrollments.find(({ id }) => id === waiting.id)!.classes.length, 1);
    assert.equal(page.enrollments.length, 2);
    school.script("--write");
    assert.deepEqual(await school.page(student), page);
  });
});

/** The days of the next semester, through the calendar. */
const lastDayTo = async (through: string): Promise<void> => {
  const period = await school.database.period.findUniqueOrThrow({ where: { id: semesterId } });
  const change = {
    action: "period" as const,
    id: semesterId,
    name: period.name,
    from: "2027-01-01",
    through,
    expectedUpdatedAt: period.updatedAt.toISOString(),
  };
  const { changes } = as().calendar.academic;
  const preview = await changes.preview(change);
  await changes.confirm({
    change,
    fingerprint: preview.fingerprint,
    commandId: randomUUID(),
    confirmationText: preview.confirmationPhrase ?? undefined,
  });
};
void it("publishes while the days of the semester change, and ends with the new ones", async () => {
  for (const through of ["2027-06-25", "2027-06-30", "2027-06-25", "2027-06-30"]) {
    const { student, stay } = await withStay();
    const place = await proposal(student, stay);
    // Both may start first. The dates may ask to be confirmed again, and neither may lock the other.
    const dates = lastDayTo(through).catch((error: Error & { code?: string }) => {
      if (error.code !== "CONFLICT") throw error;
      return "again" as const;
    });
    const [, answer] = await Promise.all([publish(place), dates]);
    if (answer === "again") await lastDayTo(through);
    const { registrations } = await asFromScratch(school, student);
    assert.deepEqual(
      registrations.map((row) => row.endsOn!.toISOString().slice(0, 10)).toSorted(),
      ["2026-12-31", through],
    );
  }
});

/** Without a contract, once the class is over nothing current ties the risk to the proposal. */
const dissolved = async (): Promise<{ student: string; stay: string; id: string }> => {
  const { student, stay } = await withStay();
  school.script("--write");
  const { id } = await proposal(student, stay);
  await raise(id);
  const { classId } = await school.database.enrollment.findUniqueOrThrow({ where: { id: stay } });
  await as().semesterOrganization.dissolveClass({ id: classId });
  return { student, stay, id };
};
const move = async (id: string): Promise<void> => {
  const planId = await plannedClass();
  const { version } = await placementOf(id);
  await as().semesterOrganization.central.decide({
    semesterId,
    action: "move",
    planId,
    planVersion: 1,
    selection: [{ id, version }],
  });
};
const central = async (student: string): Promise<boolean> => {
  const board = await as().semesterOrganization.central.board({ semesterId });
  const person = board.people.find((row) => row.studentId === student)!;
  return person.riskActive;
};

void describe("the risk of leaving", () => {
  void it("lives on the registration, and the formation keeps the reason and the history", async () => {
    const { student, stay } = await withStay(LONG);
    school.script("--write");
    const { id } = await proposal(student, stay);
    await raise(id);
    const raised = await placementOf(id);
    assert.equal(raised.exitRiskActive, false);
    assert.equal(lastRisk(raised), true);
    assert.deepEqual(await risks(student), [true]);
    assert.equal(await seen(id), true);
    const page = await school.page(student);
    assert.equal(page.enrollments[0]!.risk, true);
    const board = await as().semesterOrganization.central.board({ semesterId });
    const person = board.people.find((row) => row.studentId === student)!;
    assert.equal(person.riskActive, true);
    assert.deepEqual(
      person.risks.map((risk) => risk.reason),
      ["FINANCIAL"],
    );
    await resolve(id);
    assert.deepEqual(await risks(student), [false]);
    assert.equal(await seen(id), false);
    assert.equal(lastRisk(await placementOf(id)), false);
    const history = await as().semesterOrganization.caseHistory({ id });
    // Both at the same instant here, so in either order.
    const kinds = history.map((row) => row.kind).filter((kind) => kind !== "PROPOSED");
    assert.deepEqual(kinds.toSorted(), ["REVIEW", "RISK"]);
  });

  void it("raised before the registrations existed goes to it, and closes everywhere", async () => {
    const { student, stay } = await withStay(LONG);
    const { id } = await proposal(student, stay);
    await school.database.semesterPlacement.update({
      where: { id },
      data: { exitRiskActive: true },
    });
    assert.equal(await seen(id), true);
    school.script("--write");
    const moved = await placementOf(id);
    assert.equal(moved.exitRiskActive, false);
    assert.deepEqual(await risks(student), [true]);
    assert.equal(await seen(id), true);
    await resolve(id);
    school.script("--write");
    assert.equal(await seen(id), false);
    assert.deepEqual(await risks(student), [false]);
  });

  void it("stays with the proposal while the registration is not certain", async () => {
    const { student, stay } = await withStay(LONG);
    await school.contract(student, { term: LONG });
    school.script("--write");
    const { id } = await proposal(student, stay);
    await raise(id);
    const placement = await placementOf(id);
    assert.equal(placement.exitRiskActive, true);
    assert.deepEqual(await risks(student), [false, false]);
    assert.equal(await seen(id), true);
    await resolve(id);
    assert.equal(await seen(id), false);
  });

  void it("follows the student to another class and to the contract", async () => {
    const { student, stay } = await withStay();
    school.script("--write");
    const { id } = await proposal(student, stay);
    await raise(id);
    assert.deepEqual(await risks(student), [true]);
    const progress = await school.database.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: stay },
    });
    const change = async (): Promise<string> => {
      const saved = await as().continuity.save({
        studentId: student,
        move: {
          sourceProgressId: progress.id,
          kind: "TRANSFER",
          target: { classId: await school.room(2026, 2) },
          effectiveDate: "2026-08-15",
        },
      });
      return saved.move!.entryActionId!;
    };
    const entryActionId = await change();
    assert.equal(await seen(id), true);
    await as().continuity.undo({ studentId: student, entryActionId });
    assert.equal(await seen(id), true);
    const undone = await savedOf(school, student);
    assert.equal(undone.registrations.length, 1);
    await change();
    await school.contract(student, { term: ["2026-07-01", "2027-06-30"] });
    school.script("--write");
    const { registrations } = await savedOf(school, student);
    assert.deepEqual(
      registrations.map((row) => row.risk),
      [true],
    );
    assert.equal(await seen(id), true);
  });

  void it("stays in sight when the class is dissolved and the proposal loses its origin", async () => {
    const { student, id } = await dissolved();
    assert.equal(await seen(id), true);
    await move(id);
    const moved = await placementOf(id);
    assert.equal(moved.sourceEnrollmentId, null);
    assert.equal(lastRisk(moved), true);
    assert.equal(await seen(id), true);
    assert.equal(await central(student), true);
    school.script("--write");
    assert.deepEqual(await risks(student), [true]);
    assert.equal(await seen(id), true);
    await resolve(id);
    assert.equal(await seen(id), false);
    assert.equal(await central(student), false);
    assert.deepEqual(await risks(student), [false]);
  });

  void it("stays in sight when the student goes on from another class", async () => {
    const { student, id } = await dissolved();
    const next = await school.stay(student, { entry: "2026-08-16", half: 2 });
    school.script("--write");
    const progress = await school.database.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId: next },
    });
    const { version, planId } = await placementOf(id);
    await as().semesterOrganization.savePlacement({
      id,
      version,
      semesterId,
      studentId: student,
      planId,
      stageId,
      sourceProgressId: progress.id,
      mode: "CONTINUE",
    });
    const placed = await placementOf(id);
    assert.equal(placed.sourceEnrollmentId, next);
    assert.equal(await seen(id), true);
    await resolve(id);
    assert.equal(await seen(id), false);
    assert.deepEqual(await risks(student), [false, false]);
  });

  void it("stays in sight after a renewal under the same class, with its period", async () => {
    const student = await school.student();
    const contract = await school.contract(student, { term: ["2026-07-01", "2026-09-30"] });
    const stay = await school.stay(student, { entry: "2026-07-05", half: 2 });
    school.script("--write");
    const { id } = await proposal(student, stay);
    await raise(id);
    await school.contract(student, { term: ["2026-10-01", "2027-05-31"], renewedFromId: contract });
    school.script("--write");
    assert.equal(await seen(id), true);
    const board = await as().semesterOrganization.central.board({ semesterId });
    const person = board.people.find((row) => row.studentId === student)!;
    assert.deepEqual(person.risks, [
      {
        id: contract,
        start: "2026-07-01",
        end: "2026-09-30",
        reason: "FINANCIAL",
        narrative: "Falou em parar.",
      },
    ]);
    await resolve(id);
    assert.equal(await seen(id), false);
    assert.deepEqual(await risks(student), [false, false]);
  });

  void it("is only closed for the period somebody named", async () => {
    const { student, stay } = await withStay(LONG);
    const other = await school.contract(student, { term: LONG });
    school.script("--write");
    const { id } = await proposal(student, stay);
    await school.database.registration.updateMany({
      where: { studentId: student },
      data: { risk: true },
    });
    await assert.rejects(resolve(id), /mais de um período/u);
    assert.deepEqual(await risks(student), [true, true]);
    const { version } = await placementOf(id);
    await as().semesterOrganization.recordCase({
      id,
      semesterId,
      eventId: randomUUID(),
      version,
      kind: "REVIEW",
      reassessment: "RESOLVED",
      risks: [other],
    });
    const { registrations } = await savedOf(school, student);
    assert.deepEqual(
      registrations.filter((row) => row.risk).map((row) => row.id === other),
      [false],
    );
    assert.equal(await seen(id), true);
    await resolve(id);
    assert.equal(await seen(id), false);
  });

  void it("marked on the student's page tells the formation why, and closes there too", async () => {
    const { student, stay } = await withStay(LONG);
    school.script("--write");
    const { id } = await proposal(student, stay);
    const save = async (risk: boolean): Promise<void> => {
      const ledger = await school.page(student);
      const [enrollment] = ledger.enrollments;
      await as().finance.saveStudentLedger({
        studentId: student,
        commandId: randomUUID(),
        version: ledger.version,
        text: risk ? "Risco marcado" : "Risco retirado",
        enrollments: { put: [{ ...enrollment!, risk }], remove: [] },
        charges: { put: [], remove: [] },
        ...(risk && { risks: [{ enrollmentId: enrollment!.id, reason: "FINANCIAL" as const }] }),
      });
    };
    await save(true);
    const board = await as().semesterOrganization.central.board({ semesterId });
    const person = board.people.find((row) => row.studentId === student)!;
    assert.deepEqual(
      person.risks.map((risk) => risk.reason),
      ["FINANCIAL"],
    );
    assert.equal(lastRisk(await placementOf(id)), true);
    await save(false);
    assert.equal(await seen(id), false);
    assert.equal(lastRisk(await placementOf(id)), false);
  });
});

type Reason = "FINANCIAL" | "DISINTEREST";
type Marks = Record<string, Reason | null>;
/** Marks with a reason, or closes, on the student's page. */
const onPage = async (student: string, marks: Marks): Promise<StudentLedger> => {
  const ledger = await school.page(student);
  const put = ledger.enrollments.flatMap((row) =>
    row.id in marks ? [{ ...row, risk: marks[row.id] !== null }] : [],
  );
  return as().finance.saveStudentLedger({
    studentId: student,
    commandId: randomUUID(),
    version: ledger.version,
    text: "Risco de saída",
    enrollments: { put, remove: [] },
    charges: { put: [], remove: [] },
    risks: Object.entries(marks).flatMap(([enrollmentId, reason]) =>
      reason ? [{ enrollmentId, reason }] : [],
    ),
  });
};
const revert = (ledger: StudentLedger): Promise<StudentLedger> =>
  as().finance.revertStudentLedger({
    studentId: ledger.studentId,
    commandId: randomUUID(),
    version: ledger.version,
    changeId: ledger.changes.at(-1)!.id,
    reach: "ONLY",
  });
const reasons = async (student: string): Promise<Record<string, string | null>> => {
  const board = await as().semesterOrganization.central.board({ semesterId });
  const person = board.people.find((row) => row.studentId === student)!;
  return Object.fromEntries(person.risks.map(({ id, reason }) => [String(id), reason]));
};
const resolveOnly = async (id: string, risk: string): Promise<void> => {
  const { version } = await placementOf(id);
  await as().semesterOrganization.recordCase({
    id,
    semesterId,
    eventId: randomUUID(),
    version,
    kind: "REVIEW",
    reassessment: "RESOLVED",
    risks: [risk],
  });
};

/** As the version before recorded it: without saying which risk it is about. */
const forget = (id: string): Promise<number> => school.database.$executeRaw`
  UPDATE "SemesterPlacementRevision" SET snapshot = snapshot - 'risk'
  WHERE placement_id = ${id}::uuid`;

void describe("the reason of each risk", () => {
  void it("stays with its own contract when the other is resolved, undone and redone", async () => {
    const { student, stay } = await withStay(LONG);
    const second = await school.contract(student, { term: LONG });
    school.script("--write");
    const { id } = await proposal(student, stay);
    const { registrations } = await savedOf(school, student);
    const first = registrations.find((row) => row.id !== second)!.id;
    await onPage(student, { [first]: "FINANCIAL" });
    await onPage(student, { [second]: "DISINTEREST" });
    assert.deepEqual(await reasons(student), { [first]: "FINANCIAL", [second]: "DISINTEREST" });
    const closed = await onPage(student, { [second]: null });
    assert.deepEqual(await reasons(student), { [first]: "FINANCIAL" });
    const undone = await revert(closed);
    assert.deepEqual(await reasons(student), { [first]: "FINANCIAL", [second]: "DISINTEREST" });
    await revert(undone);
    assert.deepEqual(await reasons(student), { [first]: "FINANCIAL" });
    const history = await as().semesterOrganization.caseHistory({ id });
    const about = history
      .filter((act) => act.kind === "RISK")
      .map((act) => `${act.risks.map((risk) => risk.id).join(",")} ${act.riskReason}`);
    assert.deepEqual(
      about.toSorted(),
      [`${first} FINANCIAL`, `${second} DISINTEREST`, `${second} DISINTEREST`].toSorted(),
    );
  });

  void it("stays with its own period when the renewal's is resolved in the formation", async () => {
    const student = await school.student();
    const before = await school.contract(student, { term: ["2026-07-01", "2026-09-30"] });
    const renewal = await school.contract(student, {
      term: ["2026-10-01", "2027-05-31"],
      renewedFromId: before,
    });
    const stay = await school.stay(student, { entry: "2026-07-05", half: 2 });
    school.script("--write");
    const { id } = await proposal(student, stay);
    await onPage(student, { [before]: "FINANCIAL" });
    await onPage(student, { [renewal]: "DISINTEREST" });
    await resolveOnly(id, renewal);
    assert.deepEqual(await reasons(student), { [before]: "FINANCIAL" });
  });

  void it("comes from an old record while it is the only risk the proposal ever had", async () => {
    const { student, stay } = await withStay(LONG);
    const { id } = await proposal(student, stay);
    await raise(id);
    await forget(id);
    school.script("--write");
    const { registrations } = await savedOf(school, student);
    const only = registrations[0]!.id;
    assert.deepEqual(await reasons(student), { [only]: "FINANCIAL" });
    const undone = await revert(await onPage(student, { [only]: null }));
    assert.deepEqual(await reasons(student), { [only]: "FINANCIAL" });
    const reopened = await revert(await revert(undone));
    assert.equal(reopened.enrollments[0]!.risk, true);
    assert.deepEqual(await reasons(student), { [only]: "FINANCIAL" });
  });

  void it("is not guessed from old records of two risks, resolved, undone or redone", async () => {
    const { student, stay } = await withStay(LONG);
    const second = await school.contract(student, { term: LONG });
    school.script("--write");
    const { id } = await proposal(student, stay);
    const { registrations } = await savedOf(school, student);
    const first = registrations.find((row) => row.id !== second)!.id;
    await onPage(student, { [first]: "FINANCIAL" });
    await onPage(student, { [second]: "DISINTEREST" });
    await forget(id);
    assert.deepEqual(await reasons(student), { [first]: null, [second]: null });
    const closed = await onPage(student, { [second]: null });
    assert.deepEqual(await reasons(student), { [first]: null });
    const undone = await revert(closed);
    assert.deepEqual(await reasons(student), { [first]: null, [second]: null });
    await revert(undone);
    assert.deepEqual(await reasons(student), { [first]: null });
  });

  void it("is not lent by an old record to another risk that nobody explained", async () => {
    const { student, stay } = await withStay(LONG);
    const { id } = await proposal(student, stay);
    await raise(id);
    await forget(id);
    school.script("--write");
    const { registrations } = await savedOf(school, student);
    const old = registrations[0]!.id;
    const other = await school.contract(student, { term: LONG });
    school.script("--write");
    await school.database.registration.update({ where: { id: other }, data: { risk: true } });
    assert.deepEqual(await reasons(student), { [old]: null, [other]: null });
    await resolveOnly(id, old);
    assert.deepEqual(await reasons(student), { [other]: null });
    const undone = await revert(await onPage(student, { [other]: null }));
    assert.deepEqual(await reasons(student), { [other]: null });
    await revert(undone);
    assert.deepEqual(await reasons(student), {});
    // The same when the resolution is an old record too.
    await school.database.registration.update({ where: { id: other }, data: { risk: true } });
    await forget(id);
    assert.deepEqual(await reasons(student), { [other]: null });
  });
});

const later = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms);
  });
/** Holds every change of risk for a while, without any lock of its own. */
async function slowly(act: () => Promise<void>): Promise<void> {
  const { database } = school;
  await database.$executeRaw`
    CREATE FUNCTION wait_a_little() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN PERFORM pg_sleep(1.2); RETURN NEW; END $$`;
  await database.$executeRaw`
    CREATE TRIGGER wait_a_little BEFORE UPDATE OF risk ON registrations
    FOR EACH ROW EXECUTE FUNCTION wait_a_little()`;
  try {
    await act();
  } finally {
    await database.$executeRaw`DROP FUNCTION wait_a_little() CASCADE`;
  }
}

void describe("two people on the same risk at once", () => {
  for (const pageFirst of [true, false])
    void it(`${pageFirst ? "the page" : "the formation"} first: both save, or the second is told to look again`, async () => {
      const { student, stay } = await withStay(LONG);
      school.script("--write");
      const { id } = await proposal(student, stay);
      const { registrations } = await savedOf(school, student);
      const page = async (): Promise<void> => {
        await onPage(student, { [registrations[0]!.id]: "DISINTEREST" });
      };
      const formation = (): Promise<void> => raise(id);
      const [first, second] = pageFirst ? [page, formation] : [formation, page];
      await slowly(async () => {
        const started = first();
        await later(350);
        const [one, two] = await Promise.allSettled([started, second()]);
        assert.equal(one.status, "fulfilled");
        if (two.status === "rejected")
          assert.equal((two.reason as { code?: string }).code, "CONFLICT");
      });
      assert.deepEqual(await risks(student), [true]);
    });

  void it("answers whoever the database interrupts with what to do, and saves nothing", async () => {
    const { student, stay } = await withStay(LONG);
    school.script("--write");
    const { id } = await proposal(student, stay);
    const { registrations } = await savedOf(school, student);
    const registration = registrations[0]!.id;
    await school.database.$transaction(
      async (tx) => {
        // The other side never gives way first.
        await tx.$executeRaw`SET LOCAL deadlock_timeout = '20s'`;
        await tx.$queryRaw`SELECT id FROM "SemesterPlacement" WHERE id = ${id}::uuid FOR UPDATE`;
        const saving = assert.rejects(onPage(student, { [registration]: "FINANCIAL" }), {
          code: "CONFLICT",
          message: /Nada foi salvo; confira/u,
        });
        await later(400);
        await lockRegistrations(tx, [student]);
        await saving;
      },
      { timeout: 20_000 },
    );
    assert.deepEqual(await risks(student), [false]);
  });
});
