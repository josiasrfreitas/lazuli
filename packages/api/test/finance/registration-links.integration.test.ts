import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";
import { settleRegistrations } from "@lazuli/db/registrations";
import { SESSIONS_GENERATE_WORKFLOW } from "@lazuli/job-contracts";
import type { CreateMonthlyContractInput } from "@lazuli/validators";
import { applyCalendarChange } from "../../src/calendar/change-apply.js";
import { openEnrollmentAtStage } from "../../src/enrollment/data.js";
import { finance } from "../../src/finance/index.js";
import {
  deleteStudent,
  previewStudentDeletion,
  restoreStudent,
} from "../../src/students/deletion.js";
import { emptySchool, NOW, type School } from "../support/registration-backfill.js";
import { asFromScratch, savedOf, type Saved } from "../support/registration-checks.js";

const TODAY = "2026-08-15";
const YEAR: [string, string] = ["2026-01-01", "2026-12-31"];
const FIRST: [string, string] = ["2026-01-01", "2026-06-30"];
const SECOND: [string, string] = ["2026-07-01", "2026-12-31"];
type Service = ReturnType<typeof createCaller>;
let school: School;
let staff: StaffUser;
let stageId: string;
const as = (now = NOW): Service =>
  createCaller({
    db: school.database,
    staffUser: staff,
    now,
    sessionGenerationQueue: {
      enqueueSessionsGenerate: (payload) =>
        Promise.resolve({ workflowName: SESSIONS_GENERATE_WORKFLOW, jobId: "job", payload }),
    },
  });

before(async () => {
  school = await emptySchool();
  const user = await school.database.user.create({
    data: { id: randomUUID(), email: "staff@example.org", name: "Equipe", role: "ADMIN" },
  });
  staff = { id: user.id, role: "ADMIN", name: user.name, email: user.email, isEnabled: true };
  const settings = {
    tuitionCeilingCents: 30_000,
    maximumDiscountPct: 20,
    punctualityDiscountPct: 0,
    interestRatePctMonthly: 0,
    cancellationFeePct: 20,
  };
  await school.database.financeSettings.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", ...settings },
    update: settings,
  });
  const stage = await school.database.stage.findFirstOrThrow();
  stageId = stage.id;
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

const saved = (studentId: string): Promise<Saved> => savedOf(school, studentId);
const assertAsFromScratch = (studentId: string): Promise<Saved> => asFromScratch(school, studentId);

const contractInput = async (
  studentId: string,
  input: { startsOn: string; months?: number; renewedFromId?: string },
): Promise<CreateMonthlyContractInput> => {
  const payer = await school.database.payer.create({ data: { name: "PAGADOR SINTETICO" } });
  return {
    commandId: randomUUID(),
    studentId,
    payerId: payer.id,
    agreedOn: TODAY,
    startsOn: input.startsOn,
    durationMonths: input.months ?? 6,
    firstDueDate: input.startsOn,
    monthlyAmountCents: 30_000,
    ...(input.renewedFromId && { renewedFromId: input.renewedFromId }),
  };
};
const enroll = async (
  studentId: string,
  input: { half: 1 | 2; year?: number; entryDate?: string },
): Promise<string> => {
  const { enrollment } = await as().enrollment.create({
    studentId,
    classId: await school.room(input.year ?? 2026, input.half),
    stageId,
    ...(input.entryDate && { entryDate: new Date(input.entryDate) }),
  });
  return enrollment.id;
};
/** The way the class formation enters who has no contract yet. */
const enterWithoutContract = async (studentId: string): Promise<string> => {
  const classId = await school.room(2026, 2);
  const { enrollment } = await school.database.$transaction((tx) =>
    openEnrollmentAtStage({
      database: tx,
      studentId,
      classId,
      entryDate: new Date(TODAY),
      stageId,
      capacityOverrideReason: undefined,
      contractPending: true,
    }),
  );
  return enrollment.id;
};
const actionOf = async (
  enrollmentId: string,
  kind: "ENTRY" | "EXIT" | "PAUSE",
): Promise<string> => {
  const { id } = await school.database.enrollmentAction.findFirstOrThrow({
    where: { enrollmentId, kind },
    orderBy: { createdAt: "desc" },
  });
  return id;
};
const terminate = async (contractId: string, enrollmentIds: string[]): Promise<void> => {
  const preview = await as().finance.previewTermination({ contractId });
  await as().finance.confirmTermination({
    contractId,
    commandId: randomUUID(),
    version: preview.version,
    feeCents: 0,
    retainedChargesCents: 0,
    dueDate: "2026-08-20",
    enrollmentIds,
    reason: "Mudança de cidade",
    acknowledged: true,
  });
};
const extend = async (contractId: string, extendEndsOn: string): Promise<string> => {
  const service = finance(school.database, staff.id);
  const values = { contractId, operations: [], extendEndsOn };
  const preview = await service.previewContractRestructure({ values, now: NOW });
  const { restructureId } = await school.database.$transaction((tx) =>
    finance(tx, staff.id).confirmContractRestructure({
      values: {
        ...values,
        commandId: randomUUID(),
        version: preview.version,
        reason: "Prazo combinado",
      },
      actorName: "Equipe",
      now: NOW,
    }),
  );
  return restructureId;
};
const move = async (studentId: string, effectiveDate = TODAY): Promise<string> => {
  const progress = await school.database.pedagogicalProgress.findFirstOrThrow({
    where: { enrollment: { studentId, deletedAt: null }, endDate: null, deletedAt: null },
  });
  const future = effectiveDate > "2026-12-31";
  const result = await as().continuity.save({
    studentId,
    move: {
      sourceProgressId: progress.id,
      kind: "TRANSFER",
      target: { classId: future ? await school.room(2027, 1) : await school.room(2026, 2) },
      effectiveDate,
    },
  });
  return result.move!.entryActionId!;
};

type Path = {
  name: string;
  /** What was there before the registrations existed. */
  given: (studentId: string) => Promise<string[]>;
  act: (studentId: string, ids: string[]) => Promise<object | string | void>;
  registrations: number;
};
const classOnly = async (studentId: string): Promise<string[]> => [
  await school.stay(studentId, { entry: "2026-07-05", half: 2 }),
];
const withContract = async (studentId: string): Promise<string[]> => [
  await school.contract(studentId, { term: YEAR, due: "2026-09-10" }),
  await school.stay(studentId, { entry: "2026-07-05", half: 2 }),
];
const paths: Path[] = [
  {
    name: "a contract for who only had the class",
    given: classOnly,
    act: async (id) =>
      as().finance.createMonthlyContract(await contractInput(id, { startsOn: "2026-07-01" })),
    registrations: 1,
  },
  {
    name: "a renewal under a class that goes on",
    given: async (id) => [
      await school.contract(id, { term: ["2026-01-01", "2026-08-31"] }),
      await school.stay(id, { entry: "2026-07-05", half: 2 }),
    ],
    act: async (id, [renewedFromId]) =>
      as().finance.createMonthlyContract(
        await contractInput(id, { startsOn: "2026-09-01", renewedFromId: renewedFromId! }),
      ),
    registrations: 2,
  },
  {
    name: "a contract extended over the class",
    given: async (id) => [
      await school.contract(id, { term: FIRST, due: "2026-06-10" }),
      await school.stay(id, { entry: "2026-07-05", half: 2 }),
    ],
    act: async (_id, [contract]) => extend(contract!, "2026-12-31"),
    registrations: 1,
  },
  {
    name: "the extension undone",
    given: async (id) => [
      await school.contract(id, { term: FIRST, due: "2026-06-10" }),
      await school.stay(id, { entry: "2026-07-05", half: 2 }),
    ],
    act: async (_id, [contractId]) => {
      const restructureId = await extend(contractId!, "2026-12-31");
      await school.database.$transaction((tx) =>
        finance(tx, staff.id).undoContractRestructure({
          values: { contractId: contractId!, restructureId, commandId: randomUUID() },
          actorName: "Equipe",
          now: NOW,
        }),
      );
    },
    registrations: 2,
  },
  {
    name: "a termination that ends the class",
    given: withContract,
    act: (_id, [contract, stay]) => terminate(contract!, [stay!]),
    registrations: 1,
  },
  {
    name: "a termination undone",
    given: withContract,
    act: async (_id, [contractId, stay]) => {
      await terminate(contractId!, [stay!]);
      await as().finance.undoTermination({ contractId: contractId! });
    },
    registrations: 1,
  },
  {
    name: "an entry in a class",
    given: async (id) => [await school.contract(id, { term: YEAR })],
    act: (id) => enroll(id, { half: 2 }),
    registrations: 1,
  },
  {
    name: "an entry ahead, and its cancellation",
    given: async (id) => [await school.contract(id, { term: ["2026-01-01", "2027-06-30"] })],
    act: async (id) => {
      const entry = await enroll(id, { half: 1, year: 2027, entryDate: "2027-01-05" });
      const linked = await saved(id);
      assert.equal(linked.links.length, 1);
      await as().enrollment.cancelScheduled({ actionId: await actionOf(entry, "ENTRY") });
    },
    registrations: 1,
  },
  {
    name: "a pause today",
    given: classOnly,
    act: (_id, [enrollmentId]) =>
      as().enrollment.close({ enrollmentId: enrollmentId!, reason: "SUSPENDED" }),
    registrations: 1,
  },
  {
    name: "a corrected exit",
    given: classOnly,
    act: async (_id, [enrollmentId]) => {
      await as().enrollment.close({ enrollmentId: enrollmentId!, reason: "SUSPENDED" });
      const values = {
        actionId: await actionOf(enrollmentId!, "PAUSE"),
        effectiveDate: new Date("2026-08-01"),
      };
      const { version } = await as().enrollment.previewCorrection(values);
      await as().enrollment.applyCorrection({
        ...values,
        expectedVersion: version,
        justification: "Data informada pela família",
      });
    },
    registrations: 1,
  },
  {
    name: "a change of class",
    given: classOnly,
    act: (id) => move(id),
    registrations: 2,
  },
  {
    name: "a change of class undone",
    given: classOnly,
    act: async (studentId) =>
      as().continuity.undo({ studentId, entryActionId: await move(studentId) }),
    registrations: 1,
  },
  {
    name: "a change of class for the next semester",
    given: withContract,
    act: (id) => move(id, "2027-01-05"),
    registrations: 2,
  },
  {
    name: "a student who leaves",
    given: withContract,
    act: (id) => as().students.setStatus({ id, status: "DROPPED" }),
    registrations: 1,
  },
  {
    name: "a student deleted and restored",
    given: withContract,
    act: async (id) => {
      const { database } = school;
      await database.$transaction(async (tx) => {
        const { version } = await previewStudentDeletion({ database: tx, id, now: NOW });
        await deleteStudent({
          database: tx,
          values: { id, version, reason: "Cadastro repetido" },
          now: NOW,
        });
      });
      assert.deepEqual(await saved(id), { registrations: [], links: [], contracts: [] });
      await database.$transaction((tx) => restoreStudent({ database: tx, id }));
    },
    registrations: 1,
  },
  {
    name: "the dates of the semester",
    given: classOnly,
    act: async (_id, [enrollmentId]) => {
      const { class: room } = await school.database.enrollment.findUniqueOrThrow({
        where: { id: enrollmentId! },
        select: { class: { select: { semester: true } } },
      });
      const { id, name } = room.semester;
      const change = {
        action: "period" as const,
        id,
        name,
        from: "2026-07-01",
        expectedUpdatedAt: room.semester.updatedAt.toISOString(),
      };
      const apply = (through: string): Promise<object> =>
        school.database.$transaction((tx) =>
          applyCalendarChange(tx, {
            change: { ...change, through },
            actorId: staff.id,
            now: NOW,
          }),
        );
      await apply("2026-12-20");
    },
    registrations: 1,
  },
];

void describe("contract, class and registration stay together after", () => {
  for (const path of paths)
    for (const [when, first] of [
      ["with the script never run", false],
      ["after the script", true],
    ] as const)
      void it(`${path.name}, ${when}`, async () => {
        const student = await school.student();
        const ids = await path.given(student);
        if (first) assert.notEqual(school.script("--write").code, 1);
        await path.act(student, ids);
        const { registrations } = await assertAsFromScratch(student);
        assert.equal(registrations.length, path.registrations);
      });
});

const byHand = async (
  studentId: string,
  input: { term: [string, string]; enrollmentId?: string },
): Promise<string> => {
  const { id } = await school.database.registration.create({
    data: {
      studentId,
      startsOn: new Date(input.term[0]),
      endsOn: new Date(input.term[1]),
      createdById: staff.id,
      updatedById: staff.id,
      ...(input.enrollmentId && {
        enrollments: { create: { enrollmentId: input.enrollmentId } },
      }),
    },
  });
  return id;
};
const linksOf = async (studentId: string): Promise<string[]> => {
  const { links } = await saved(studentId);
  return links.map((link) => `${link.registrationId} ${link.enrollmentId}`);
};
const contractOf = async (studentId: string): Promise<string | null> => {
  const contract = await school.database.contract.findFirstOrThrow({ where: { studentId } });
  return contract.registrationId;
};

void describe("what staff did by hand", () => {
  void it("waits for the class and then for the contract, without a second registration", async () => {
    const student = await school.student();
    // Six months as a contract counts them.
    const waiting = await byHand(student, { term: ["2026-07-01", "2027-01-01"] });
    const stay = await enterWithoutContract(student);
    assert.deepEqual(await linksOf(student), [`${waiting} ${stay}`]);
    await as().finance.createMonthlyContract(
      await contractInput(student, { startsOn: "2026-07-01" }),
    );
    assert.equal(await contractOf(student), waiting);
    const page = await school.page(student);
    assert.equal(page.enrollments.length, 1);
    assert.equal(page.enrollments[0]!.classes.length, 1);
    assert.match(school.script("--write").last, /: 0 registrations and 0 class links created/u);
    assert.deepEqual(await school.page(student), page);
  });

  void it("is not guessed when two of them could be the one", async () => {
    const student = await school.student();
    await byHand(student, { term: ["2026-07-01", "2026-09-30"] });
    await byHand(student, { term: ["2026-10-01", "2026-12-31"] });
    const over = await contractInput(student, { startsOn: "2026-07-01" });
    await assert.rejects(as().finance.createMonthlyContract(over), /use Combinar mensalidades/u);
    assert.equal(await school.database.contract.count({ where: { studentId: student } }), 0);
    // From before that was refused.
    await school.contract(student, { term: ["2026-07-01", "2027-01-01"] });
    await settleRegistrations(school.database, [student]);
    assert.equal(await contractOf(student), null);
    assert.match(school.script().lines.join("\n"), /REGISTRATION_WAITING/u);
  });

  void it("keeps the class where it was put, whatever the dates say", async () => {
    const student = await school.student();
    const stay = await school.stay(student, { entry: "2026-07-05", half: 2 });
    const chosen = await byHand(student, { term: FIRST, enrollmentId: stay });
    await as().finance.createMonthlyContract(
      await contractInput(student, { startsOn: "2026-07-01" }),
    );
    await as().enrollment.close({ enrollmentId: stay, reason: "SUSPENDED" });
    assert.deepEqual(await linksOf(student), [`${chosen} ${stay}`]);
  });

  void it("keeps the charge of a class that later gets its contract", async () => {
    const student = await school.student();
    const stay = await enterWithoutContract(student);
    const payer = await school.database.payer.create({ data: { name: "PAGADOR SINTETICO" } });
    await school.database.order.create({
      data: {
        payerId: payer.id,
        registrationId: stay,
        kind: "OTHER",
        principalAmountCents: 5000,
        startDate: new Date(TODAY),
        dueDay: 15,
        beneficiaries: { create: { studentId: student } },
        installments: {
          create: { sequenceNumber: 1, dueDate: new Date(TODAY), amountCents: 5000 },
        },
      },
    });
    await as().finance.createMonthlyContract(
      await contractInput(student, { startsOn: "2026-07-01" }),
    );
    assert.equal(await contractOf(student), stay);
    const page = await school.page(student);
    assert.equal(page.enrollments.length, 1);
  });

  void it("keeps the registration that the history of the page cites", async () => {
    const student = await school.student();
    const stay = await enterWithoutContract(student);
    await school.database.studentLedgerChange.create({
      data: {
        id: randomUUID(),
        createdAt: NOW,
        studentId: student,
        text: "Cobrança lançada",
        enrollments: [],
        charges: [{ before: null, after: { enrollmentId: stay } }],
        others: [],
        actorId: staff.id,
      },
    });
    await as().finance.createMonthlyContract(
      await contractInput(student, { startsOn: "2026-07-01" }),
    );
    assert.equal(await contractOf(student), stay);
  });
});

function signal(): { given: Promise<void>; give: () => void } {
  let give!: () => void;
  const given = new Promise<void>((done) => {
    give = done;
  });
  return { given, give: () => give() };
}

void describe("two people at the same time", () => {
  void it("link the contract of one to the class of the other, whoever ends last", async () => {
    for (let round = 0; round < 5; round += 1) {
      const student = await school.student();
      const input = await contractInput(student, { startsOn: "2026-07-01" });
      await Promise.all([as().finance.createMonthlyContract(input), enterWithoutContract(student)]);
      const { registrations, links } = await assertAsFromScratch(student);
      assert.equal(registrations.length, 1);
      assert.equal(links.length, 1);
    }
  });

  void it("read what the first did when both changes are already written", async () => {
    const student = await school.student();
    const { database } = school;
    const written = signal();
    const go = signal();
    const contract = database.$transaction(async (tx) => {
      await tx.contract.create({
        data: {
          student: { connect: { id: student } },
          payer: { create: { name: "PAGADOR SINTETICO" } },
          startsOn: new Date(SECOND[0]),
          endsOn: new Date(SECOND[1]),
        },
      });
      written.give();
      await go.given;
      await settleRegistrations(tx, [student]);
    });
    await written.given;
    // The contract is not visible yet, so the class makes a registration of its own.
    const stay = await enterWithoutContract(student);
    assert.deepEqual(await linksOf(student), [`${stay} ${stay}`]);
    go.give();
    await contract;
    const { registrations } = await assertAsFromScratch(student);
    assert.equal(registrations.length, 1);
  });

  void it("leave a renewal and a change of class linked, beside the script", async () => {
    const student = await school.student();
    const [contract] = await withContract(student);
    await Promise.all([
      move(student),
      extend(contract!, "2027-01-31"),
      Promise.resolve().then(() => school.script("--write")),
    ]);
    const { registrations, links } = await assertAsFromScratch(student);
    assert.equal(registrations.length, 1);
    assert.equal(links.length, 2);
  });
});
