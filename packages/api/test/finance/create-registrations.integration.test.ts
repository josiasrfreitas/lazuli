import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { db } from "@lazuli/db";
import type { StudentLedger } from "@lazuli/validators";
import { emptySchool, type School } from "../support/registration-backfill.js";

const FIRST: [string, string] = ["2026-01-01", "2026-06-30"];
const SECOND: [string, string] = ["2026-07-01", "2026-12-31"];
let school: School;
before(async () => {
  school = await emptySchool();
});
beforeEach(async () => {
  await school.database.$executeRaw`TRUNCATE "Student", "Payer" CASCADE`;
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

type Saved = { registrations: string[]; links: string[]; contracts: string[] };
/** Everything the script may touch, in a form that is easy to compare. */
async function saved(): Promise<Saved> {
  const { database } = school;
  const registrations = await database.registration.findMany();
  const links = await database.registrationEnrollment.findMany();
  const contracts = await database.contract.findMany({ where: { registrationId: { not: null } } });
  return {
    registrations: registrations.map(({ id }) => id).toSorted(),
    links: links.map((row) => `${row.registrationId} ${row.enrollmentId}`).toSorted(),
    contracts: contracts.map((row) => `${row.id} ${row.registrationId}`).toSorted(),
  };
}
const NOTHING: Saved = { registrations: [], links: [], contracts: [] };
const pages = (students: string[]): Promise<StudentLedger[]> =>
  Promise.all(students.map((id) => school.page(id)));

/** Simulates, writes, repeats and undoes, with the page the same all along. */
async function roundTrip(
  students: string[],
  expected: { saved: Saved; code: 0 | 3; last: string },
): Promise<void> {
  const page = await pages(students);
  const simulated = school.script();
  assert.equal(simulated.code, expected.code);
  assert.deepEqual(await saved(), NOTHING);
  const written = school.script("--write");
  assert.equal(written.code, expected.code, written.lines.join("\n"));
  assert.match(written.last, new RegExp(`^${expected.last}`, "u"));
  const all = {
    registrations: expected.saved.registrations.toSorted(),
    links: expected.saved.links.toSorted(),
    contracts: expected.saved.contracts.toSorted(),
  };
  assert.deepEqual(await saved(), all);
  assert.deepEqual(await pages(students), page);
  assert.match(school.script("--write").last, /: 0 registrations and 0 class links created/u);
  assert.deepEqual(await saved(), all);
  assert.doesNotMatch([...simulated.lines, ...written.lines].join("\n"), /SINTETICO/u);

  school.script("--undo", written.run);
  assert.deepEqual(await saved(), all);
  assert.equal(school.script("--undo", written.run, "--write").code, 0);
  assert.deepEqual(await saved(), NOTHING);
  assert.deepEqual(await pages(students), page);
}

void describe("the registrations of students who were already there", () => {
  void it("follow each contract, and a class that runs through the renewal stays in both", async () => {
    const student = await school.student();
    const old = await school.contract(student, { term: FIRST, due: "2026-02-10" });
    const renewal = await school.contract(student, { term: SECOND, renewedFromId: old });
    const early = await school.stay(student, { entry: "2026-02-01", exit: "2026-05-30", half: 1 });
    const through = await school.stay(student, {
      entry: "2026-06-01",
      exit: "2026-08-30",
      half: 1,
    });
    await roundTrip([student], {
      code: 0,
      last: "PASS: 2 registrations and 3 class links created",
      saved: {
        registrations: [old, renewal],
        contracts: [`${old} ${old}`, `${renewal} ${renewal}`],
        links: [`${old} ${early}`, `${old} ${through}`, `${renewal} ${through}`],
      },
    });
    school.script("--write");
    const row = await school.database.registration.findUniqueOrThrow({ where: { id: renewal } });
    assert.equal(row.renewedFromId, old);
    assert.equal(row.backfillReason, "CONTRACT");
    const [link] = await school.database.registrationEnrollment.findMany({
      where: { enrollmentId: early },
    });
    assert.equal(link?.backfillReason, "IN_TERM");
    assert.equal(link.backfillRunId, row.backfillRunId);
  });

  void it("are not guessed for a class between two contracts or beside one without dates", async () => {
    const both = await school.student();
    const one = await school.contract(both, { term: FIRST });
    const other = await school.contract(both, { term: ["2026-03-01", "2026-12-31"] });
    const doubtful = await school.stay(both, { entry: "2026-02-01", half: 1 });
    const undated = await school.student();
    // Recorded long before the script ran: the page dates it by the contract, not by the run.
    const vague = await school.contract(undated, { createdAt: new Date("2025-03-01T15:00:00Z") });
    const beside = await school.stay(undated, { entry: "2026-02-01", half: 1 });
    await roundTrip([both, undated], {
      code: 3,
      last: "REVIEW: 3 registrations and 0 class links created, 2 left to decide",
      saved: {
        registrations: [one, other, vague],
        contracts: [`${one} ${one}`, `${other} ${other}`, `${vague} ${vague}`],
        links: [],
      },
    });
    const lines = school.script().lines.filter((line) => line.startsWith("review"));
    const around = [one, other].toSorted().join(", ");
    assert.deepEqual(
      lines.toSorted(),
      [
        `review class ${doubtful} of student ${both}: SIMULTANEOUS_CONTRACTS (contracts ${around})`,
        `review class ${beside} of student ${undated}: CONTRACT_WITHOUT_DATES (contracts ${vague})`,
      ].toSorted(),
    );
  });

  void it("end with the contract, and a class without one gets its own", async () => {
    const ended = await school.student();
    const contract = await school.contract(ended, {
      term: ["2026-01-01", "2026-12-31"],
      endedOn: "2026-04-15",
    });
    const during = await school.stay(ended, { entry: "2026-02-01", exit: "2026-04-15", half: 1 });
    const later = await school.stay(ended, { entry: "2026-08-01", half: 2 });
    const classOnly = await school.student();
    const alone = await school.stay(classOnly, {
      entry: "2026-02-01",
      exit: "2026-05-10",
      half: 1,
    });
    await roundTrip([ended, classOnly], {
      code: 0,
      last: "PASS: 3 registrations and 3 class links created",
      saved: {
        registrations: [contract, later, alone],
        contracts: [`${contract} ${contract}`],
        links: [`${contract} ${during}`, `${later} ${later}`, `${alone} ${alone}`],
      },
    });
  });

  void it("leave deleted students, contracts and classes out", async () => {
    const { database } = school;
    const deletedAt = new Date();
    const gone = await school.student();
    await school.contract(gone, { term: FIRST });
    await database.student.update({ where: { id: gone }, data: { deletedAt } });
    const student = await school.student();
    const contract = await school.contract(student, { term: FIRST });
    const removed = await school.contract(student, { term: FIRST });
    await database.contract.update({ where: { id: removed }, data: { deletedAt } });
    const stay = await school.stay(student, { entry: "2026-02-01", half: 1 });
    const left = await school.stay(student, { entry: "2026-02-01", exit: "2026-03-01", half: 1 });
    await database.enrollment.update({ where: { id: left }, data: { deletedAt } });
    await roundTrip([student], {
      code: 0,
      last: "PASS: 1 registrations and 1 class links created",
      saved: {
        registrations: [contract],
        contracts: [`${contract} ${contract}`],
        links: [`${contract} ${stay}`],
      },
    });
  });

  void it("stay after an undo when somebody changed them, with what they lean on", async () => {
    const { database } = school;
    const student = await school.student();
    const old = await school.contract(student, { term: FIRST });
    const renewal = await school.contract(student, { term: SECOND, renewedFromId: old });
    const other = await school.student();
    const untouched = await school.contract(other, { term: FIRST });
    const third = await school.student();
    const contract = await school.contract(third, { term: FIRST });
    const byHand = await school.stay(third, { entry: "2026-02-01", half: 1 });
    const { run } = school.script("--write");
    await database.registration.update({ where: { id: renewal }, data: { risk: true } });
    await database.registrationEnrollment.updateMany({
      where: { enrollmentId: byHand },
      data: { backfillReason: null, backfillRunId: null },
    });
    const undone = school.script("--undo", run, "--write");
    assert.equal(undone.code, 3);
    assert.deepEqual(
      undone.lines.filter((line) => line.startsWith("review")).toSorted(),
      [
        `review registration ${renewal} of student ${student}: CHANGED_AFTERWARDS`,
        `review registration ${old} of student ${student}: USED_BY_A_CHANGED_ONE`,
        `review registration ${contract} of student ${third}: CHANGED_AFTERWARDS`,
      ].toSorted(),
    );
    const now = await saved();
    assert.deepEqual(now.registrations, [old, renewal, contract].toSorted());
    assert.ok(!now.contracts.some((row) => row.startsWith(untouched)));
  });

  void it("wait for whoever is using the student and are created on the next run", async () => {
    const { database } = school;
    const edited = await school.student();
    const held = await school.contract(edited, { term: FIRST });
    const growing = await school.student();
    const first = await school.contract(growing, { term: FIRST });
    const stay = await school.stay(growing, { entry: "2026-02-01", half: 1 });
    const free = await school.student();
    const contract = await school.contract(free, { term: FIRST });
    const second = await database.$transaction(
      async (tx) => {
        await tx.contract.update({ where: { id: held }, data: { monthlyAmountCents: 31_000 } });
        // Not visible to the script yet, and enough to leave the class between two contracts.
        const { id } = await tx.contract.create({
          data: {
            student: { connect: { id: growing } },
            payer: { create: { name: "PAGADOR SINTETICO" } },
            startsOn: new Date("2026-01-01"),
            endsOn: new Date("2026-12-31"),
          },
        });
        const run = school.script("--write");
        assert.equal(run.code, 3);
        assert.deepEqual(
          run.lines.filter((line) => line.startsWith("review")).toSorted(),
          [`review student ${edited}: IN_USE`, `review student ${growing}: IN_USE`].toSorted(),
        );
        return id;
      },
      { timeout: 60_000 },
    );
    const early = await saved();
    assert.deepEqual(early.registrations, [contract]);
    assert.match(
      school.script("--write").lines.join("\n"),
      new RegExp(`review class ${stay} .*SIMULTANEOUS_CONTRACTS`, "u"),
    );
    const now = await saved();
    assert.deepEqual(now.registrations, [held, contract, first, second].toSorted());
    assert.deepEqual(now.links, []);
  });
});
