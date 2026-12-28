import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db, type Prisma } from "@lazuli/db";
import { SESSIONS_GENERATE_WORKFLOW } from "@lazuli/job-contracts";
import {
  cleanEnrollmentFixtures,
  createPersonalizedClassFor,
  createRegularClassFor,
  createStudentFor,
  ensureTeacherFor,
  ENROLLMENT_ADMIN_ID,
  seedTwoStageCatalogFor,
} from "../support/enrollment/fixtures.js";

const config = {
  prefix: "Entries489 ",
  catalogKey: "entries489",
  catalogKeyPrefix: "entries489",
  teacherId: "00000000-0000-0000-0000-000000004890",
  teacherEmail: "entries489@example.com",
  teacherName: "Entries489 Teacher",
  semesterName: "Entries489 2091.1",
  semesterStart: "2091-02-01",
  semesterEnd: "2091-06-30",
};
const admin: StaffUser = {
  id: ENROLLMENT_ADMIN_ID,
  role: "ADMIN",
  name: "Coordenação",
  email: "admin@example.com",
  isEnabled: true,
};
/** The formed semester seen before it starts, and once it is under way. */
const MOMENTS = [
  { moment: "next", today: "2091-04-16" },
  { moment: "current", today: "2091-08-14" },
] as const;
const UNDER_WAY = MOMENTS[1].today;
type Room = "first" | "second";
type Service = ReturnType<typeof createCaller>;

const at = (day: string): Service =>
  createCaller({
    db,
    staffUser: admin,
    now: new Date(`${day}T15:00:00Z`),
    sessionGenerationQueue: {
      enqueueSessionsGenerate: (payload) =>
        Promise.resolve({
          workflowName: SESSIONS_GENERATE_WORKFLOW,
          jobId: "entries489-job",
          payload,
        }),
    },
  });

async function clean(): Promise<void> {
  const semester = { name: { startsWith: config.prefix } };
  const student = { fullName: { startsWith: config.prefix } };
  await db.semesterPlacementRevision.deleteMany({ where: { placement: { semester } } });
  await db.semesterPlacement.deleteMany({ where: { semester } });
  await db.semesterClassPlan.deleteMany({ where: { semester } });
  await db.sessionGenerationRequest.deleteMany({
    where: { OR: [{ semester }, { class: { semester } }] },
  });
  await db.activityEvent.deleteMany({ where: { actorId: admin.id } });
  await db.enrollmentAction.deleteMany({ where: { enrollment: { student } } });
  await db.$transaction([
    db.pedagogicalProgress.deleteMany({ where: { enrollment: { student } } }),
    db.enrollment.deleteMany({ where: { student } }),
  ]);
  await db.classSession.deleteMany({ where: { class: { semester } } });
  await db.classTeacherAssignment.deleteMany({ where: { class: { semester } } });
  await db.classScheduleSlot.deleteMany({ where: { class: { semester } } });
  // A class points at the one it came from.
  await db.class.updateMany({ where: { semester }, data: { previousClassId: null } });
  await db.class.deleteMany({ where: { semester } });
  const guardians = await db.student.findMany({ where: student, select: { guardianId: true } });
  await cleanEnrollmentFixtures(config);
  await db.guardian.deleteMany({
    where: { id: { in: guardians.flatMap((row) => (row.guardianId ? [row.guardianId] : [])) } },
  });
}
beforeEach(clean);
after(async () => {
  await clean();
  await db.$disconnect();
});

type Organization = Service["semesterOrganization"];
type Placement = Awaited<ReturnType<Organization["detail"]>>["placements"][number];
type Person = Awaited<ReturnType<Organization["central"]["board"]>>["people"][number];
type Scene = {
  service: Organization;
  api: Service;
  today: string;
  semesterId: string;
  firstId: string;
  secondId: string;
  previousId: string;
  /** Two personalized classes of the formed semester. */
  plans: Map<Room, string>;
  regular: { id: string };
  enroll: (
    studentId: string,
    options?: { classId?: string; stageId?: string; entry?: string },
  ) => Promise<string>;
  student: (suffix: string, status?: "ACTIVE" | "INACTIVE" | "SUSPENDED") => Promise<string>;
};

async function scene(today: string): Promise<Scene> {
  const api = at(today);
  await ensureTeacherFor(config);
  const catalog = await seedTwoStageCatalogFor(config);
  const semester = await db.period.create({
    data: {
      name: `${config.prefix}2091.2`,
      startDate: new Date("2091-08-01"),
      endDate: new Date("2091-12-15"),
    },
  });
  const regular = await createRegularClassFor(config, {
    code: "regular",
    semesterId: catalog.semesterId,
    sharedStageId: catalog.firstStageId,
  });
  await db.classScheduleSlot.create({
    data: {
      classId: regular.id,
      weekday: "MONDAY",
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T15:00Z"),
    },
  });
  const plan = async (weekday: "TUESDAY" | "WEDNESDAY"): Promise<string> => {
    const created = await api.semesterOrganization.savePlan({
      semesterId: semester.id,
      scheduleType: "PERSONALIZED",
      format: "IN_PERSON",
      sharedStageId: null,
      teacherId: config.teacherId,
      slots: [{ weekday, startTime: "09:00", endTime: "10:00" }],
    });
    return created.id;
  };
  return {
    api,
    today,
    service: api.semesterOrganization,
    semesterId: semester.id,
    previousId: catalog.semesterId,
    firstId: catalog.firstStageId,
    secondId: catalog.secondStageId,
    plans: new Map([
      ["first", await plan("TUESDAY")],
      ["second", await plan("WEDNESDAY")],
    ]),
    regular,
    student: async (suffix, status = "ACTIVE") => {
      const row = await createStudentFor(config, { suffix, status });
      return row.id;
    },
    enroll: async (studentId, options = {}) => {
      const entry = new Date(options.entry ?? "2091-02-10");
      const row = await db.enrollment.create({
        data: {
          studentId,
          classId: options.classId ?? regular.id,
          entryDate: entry,
          progressRecords: {
            create: { stageId: options.stageId ?? catalog.firstStageId, startDate: entry },
          },
        },
      });
      return row.id;
    },
  };
}

async function rowOf(scope: Scene, studentId: string): Promise<Placement | undefined> {
  const board = await scope.service.detail({ semesterId: scope.semesterId });
  return board.placements.find((row) => row.studentId === studentId);
}
async function personOf(scope: Scene, studentId: string): Promise<Person | undefined> {
  const board = await scope.service.central.board({ semesterId: scope.semesterId });
  return board.people.find((person) => person.studentId === studentId);
}
const search = (scope: Scene, text: string): ReturnType<Organization["students"]> =>
  scope.service.students({ semesterId: scope.semesterId, search: text });

async function propose(
  scope: Scene,
  { studentId, plan = "first" }: { studentId: string; plan?: Room },
): Promise<string> {
  const { id } = await scope.service.savePlacement({
    semesterId: scope.semesterId,
    studentId,
    planId: scope.plans.get(plan)!,
    stageId: scope.firstId,
    sourceProgressId: null,
    mode: "ENTRY",
  });
  return id;
}

async function publish(
  scope: Scene,
  { id, plan = "first" }: { id: string; plan?: Room },
): Promise<number> {
  const board = await scope.service.detail({ semesterId: scope.semesterId });
  const group = board.plans.find((item) => item.id === scope.plans.get(plan)!);
  const row = board.placements.find((item) => item.id === id);
  assert.ok(group);
  assert.ok(row);
  const { count } = await scope.service.publish({
    planId: group.id,
    version: group.version,
    placements: [{ id, version: row.version }],
  });
  return count;
}

for (const { moment, today } of MOMENTS)
  void describe(`with the ${moment} semester`, () => {
    void it("finds who is registered and has no proposal, telling equal names apart", async () => {
      const scope = await scene(today);
      const [one, other] = [await scope.student("Ana Teste"), await scope.student("Ana Teste")];
      const paused = await scope.student("Ana Teste Parada", "SUSPENDED");
      const guardian = await db.guardian.create({
        data: { fullName: `${config.prefix}Responsável` },
      });
      await db.student.update({
        where: { id: one },
        data: { guardianId: guardian.id, birthDate: new Date("2080-03-04") },
      });
      const found = await search(scope, "ana teste");
      assert.deepEqual(new Set(found.rows.map((row) => row.id)), new Set([one, other, paused]));
      const detailed = found.rows.find((row) => row.id === one);
      assert.equal(detailed?.birthDate, "2080-03-04");
      assert.equal(detailed.guardianName, `${config.prefix}Responsável`);
      assert.equal(found.rows.find((row) => row.id === paused)?.status, "SUSPENDED");
      const inverted = await search(scope, "parada  ana");
      assert.deepEqual(
        inverted.rows.map((row) => row.id),
        [paused],
      );
      await propose(scope, { studentId: one });
      const after = await search(scope, "ana teste");
      assert.ok(!after.rows.some((row) => row.id === one));
      const person = await personOf(scope, one);
      assert.equal(person?.birthDate, "2080-03-04");
    });

    void it("names the open enrollment that conflicts as soon as the student is added", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Conflito");
      const enrollmentId = await scope.enroll(studentId);
      const id = await propose(scope, { studentId });
      const row = await rowOf(scope, studentId);
      assert.deepEqual(row?.conflict, {
        enrollmentId,
        classId: scope.regular.id,
        className: `${config.prefix}portal-regular`,
        semesterName: config.semesterName,
      });
      assert.ok(row.blockers.some((reason) => reason.startsWith("Já tem matrícula aberta em")));
      await assert.rejects(publish(scope, { id }), /Já tem matrícula aberta em/);

      // Either way out is an operation that already exists: this one is ending that enrollment.
      await scope.api.enrollment.close({
        enrollmentId,
        reason: "DROPPED",
        effectiveDate: new Date(scope.today),
      });
      const freed = await rowOf(scope, studentId);
      assert.equal(freed?.conflict, null);
      assert.equal(await publish(scope, { id }), 1);
    });

    void it("tells who already has a class here and refuses a second proposal on that track", async () => {
      const scope = await scene(today);
      const [entered, late] = [await scope.student("Escolhida"), await scope.student("Escolheu")];
      const { id: classId } = await createRegularClassFor(config, {
        code: "chosen",
        semesterId: scope.semesterId,
        sharedStageId: scope.firstId,
      });
      // Proposed first and given the class on the student page afterwards.
      const id = await propose(scope, { studentId: late });
      for (const studentId of [entered, late])
        await scope.enroll(studentId, { classId, entry: "2091-08-20" });
      const found = await search(scope, "escolhida");
      assert.deepEqual(found.rows[0]?.entered, [
        { className: `${config.prefix}portal-chosen`, entryDate: "2091-08-20" },
      ]);
      await assert.rejects(
        propose(scope, { studentId: entered }),
        /já está na turma Entries489 portal-chosen neste semestre/,
      );
      await assert.rejects(publish(scope, { id }), /Já tem matrícula aberta em/);
      assert.equal(await db.enrollment.count({ where: { studentId: late } }), 1);

      // Whoever studies now would come in as advancing, and it is refused all the same.
      const renewed = await scope.student("Renovada");
      const { track } = await db.stage.findUniqueOrThrow({
        where: { id: scope.firstId },
        select: { track: { select: { productLineId: true } } },
      });
      const elsewhere = await db.track.create({
        data: {
          ...track,
          name: `${config.prefix}outra`,
          stages: { create: { name: "Anterior", internalCode: "ANT", sequence: 1 } },
        },
        select: { stages: { select: { id: true } } },
      });
      const stageId = elsewhere.stages[0]!.id;
      const { id: studied } = await createRegularClassFor(config, {
        code: "studied",
        semesterId: scope.previousId,
        sharedStageId: stageId,
      });
      const origin = await scope.enroll(renewed, { classId: studied, stageId });
      await scope.enroll(renewed, { classId, entry: "2091-08-20" });
      const { id: sourceProgressId } = await db.pedagogicalProgress.findFirstOrThrow({
        where: { enrollmentId: origin },
      });
      await assert.rejects(
        scope.service.savePlacement({
          semesterId: scope.semesterId,
          studentId: renewed,
          planId: scope.plans.get("first")!,
          stageId: scope.firstId,
          sourceProgressId,
          mode: "ADVANCE",
        }),
        /já está na turma Entries489 portal-chosen neste semestre/,
      );

      // Proposed before for the class they are in by now: moved by mistake, it still goes back.
      const roomOf = async (): Promise<Person> => (await personOf(scope, late))!;
      const first = scope.plans.get("first")!;
      await db.semesterClassPlan.update({ where: { id: first }, data: { classId } });
      const other = [...scope.plans.values()].find((plan) => plan !== first)!;
      const { version: planVersion } = await db.semesterClassPlan.findUniqueOrThrow({
        where: { id: other },
      });
      const { version } = await roomOf();
      const semester = { semesterId: scope.semesterId };
      const selection = await scope.service.central.decide({
        ...semester,
        action: "move",
        planId: other,
        planVersion,
        selection: [{ id, version }],
      });
      await scope.service.central.decide({ ...semester, action: "undoMove", selection });
      const { planId } = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
      assert.equal(planId, first);

      // Undone on the student page, the formation takes them again.
      await db.enrollment.updateMany({
        where: { studentId: entered },
        data: { deletedAt: new Date() },
      });
      const { rows } = await search(scope, "escolhida");
      assert.deepEqual(rows[0]?.entered, []);
      await propose(scope, { studentId: entered });
    });

    void it("clears the conflict when that enrollment becomes the origin", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Origem");
      const enrollmentId = await scope.enroll(studentId);
      const id = await propose(scope, { studentId });
      const progress = await db.pedagogicalProgress.findFirstOrThrow({ where: { enrollmentId } });
      const before = await rowOf(scope, studentId);
      await scope.service.savePlacement({
        id,
        version: before?.version ?? 0,
        semesterId: scope.semesterId,
        studentId,
        planId: scope.plans.get("first")!,
        stageId: scope.secondId,
        sourceProgressId: progress.id,
        mode: "ADVANCE",
      });
      const row = await rowOf(scope, studentId);
      assert.equal(row?.conflict, null);
      assert.ok(!row.blockers.some((reason) => reason.startsWith("Já tem matrícula aberta em")));
    });

    void it("sets the stage of someone who never studied here", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Sem estágio");
      const row = await db.semesterPlacement.create({
        data: {
          semesterId: scope.semesterId,
          studentId,
          mode: "ENTRY",
          recordedById: admin.id,
        },
      });
      const person = await personOf(scope, studentId);
      assert.equal(person?.lastStage, null);
      await scope.service.central.decide({
        semesterId: scope.semesterId,
        action: "stage",
        stageId: scope.secondId,
        selection: [{ id: row.id, version: row.version }],
      });
      const placed = await personOf(scope, studentId);
      assert.equal(placed?.stageId, scope.secondId);
    });

    void it("starts over from an origin that ended before the proposal was published", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Origem encerrada");
      const enrollmentId = await scope.enroll(studentId);
      const progress = await db.pedagogicalProgress.findFirstOrThrow({ where: { enrollmentId } });
      const { id } = await scope.service.savePlacement({
        semesterId: scope.semesterId,
        studentId,
        planId: scope.plans.get("first")!,
        stageId: scope.firstId,
        sourceProgressId: progress.id,
        mode: "REPEAT",
      });
      await scope.api.enrollment.close({
        enrollmentId,
        reason: "DROPPED",
        effectiveDate: new Date(scope.today),
      });
      const board = await scope.service.detail({ semesterId: scope.semesterId });
      const plan = board.plans.find((item) => item.id === scope.plans.get("second")!);
      await scope.service.central.decide({
        semesterId: scope.semesterId,
        action: "move",
        planId: scope.plans.get("second")!,
        planVersion: plan?.version ?? 0,
        selection: [{ id, version: 1 }],
      });
      const moved = await rowOf(scope, studentId);
      assert.equal(moved?.mode, "ENTRY");
      assert.equal(moved.sourceEnrollmentId, null);
      assert.equal(await publish(scope, { id, plan: "second" }), 1);
    });

    void it("brings the previous semester once, keeps what was edited and tells who stayed out", async () => {
      const scope = await scene(today);
      const [ready, edited, inactive, ended] = [
        await scope.student("Pronto"),
        await scope.student("Editado"),
        await scope.student("Inativo", "INACTIVE"),
        await scope.student("Encerrado"),
      ];
      await scope.enroll(ready);
      await scope.enroll(edited);
      await scope.enroll(inactive);
      const enrollmentId = await scope.enroll(ended);
      await scope.api.enrollment.close({
        enrollmentId,
        reason: "DROPPED",
        effectiveDate: new Date(scope.today),
      });
      const chosen = await propose(scope, { studentId: edited, plan: "second" });
      const input = { semesterId: scope.semesterId };
      const board = await scope.service.central.board(input);
      assert.deepEqual(
        new Map(board.unprepared.map((person) => [person.studentId, person.preparable])),
        new Map([
          [ready, true],
          [inactive, false],
        ]),
      );

      const brought = await scope.service.prepare(input);
      assert.equal(brought.students, 1);
      const row = await rowOf(scope, ready);
      assert.equal(row?.publishedAt, null);
      assert.equal(row.stageId, scope.secondId);
      assert.equal(row.mode, "ADVANCE");
      assert.equal(
        row.effectiveDate?.toISOString().slice(0, 10),
        moment === "next" ? "2091-08-01" : scope.today,
      );
      // The classes of a semester under way are the ones the team opened.
      assert.equal(row.planId === null, moment === "current");
      const untouched = await db.semesterPlacement.findUniqueOrThrow({ where: { id: chosen } });
      assert.equal(untouched.planId, scope.plans.get("second")!);
      assert.equal(untouched.version, 1);

      const day = scope.today.split("-").toReversed().join("/");
      const left = await scope.service.leftOut(input);
      assert.deepEqual(
        left.map(({ studentId, reason }) => ({ studentId, reason })),
        [
          { studentId: ended, reason: `Matrícula encerrada em ${day}` },
          { studentId: inactive, reason: "Situação do cadastro: Inativo" },
        ],
      );

      const count = await db.semesterPlacement.count({ where: input });
      assert.deepEqual(await scope.service.prepare(input), { plans: 0, students: 0 });
      assert.equal(await db.semesterPlacement.count({ where: input }), count);
    });

    void it("does not bring again who was moved to another track by hand", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Outra trilha");
      await scope.enroll(studentId);
      const input = { semesterId: scope.semesterId };
      await scope.service.prepare(input);
      const line = await db.productLine.create({
        data: { key: "entries489-b", name: `${config.prefix}B`, status: "ACTIVE" },
      });
      const track = await db.track.create({
        data: { productLineId: line.id, name: `${config.prefix}B`, status: "ACTIVE" },
      });
      const stage = await db.stage.create({
        data: { trackId: track.id, name: `${config.prefix}B1`, internalCode: "e489b", sequence: 1 },
      });
      const row = await rowOf(scope, studentId);
      await scope.service.central.decide({
        ...input,
        action: "changeTrack",
        stageId: stage.id,
        selection: [{ id: row?.id ?? "", version: row?.version ?? 0 }],
      });
      const again = await scope.service.prepare(input);
      assert.equal(again.students, 0);
      assert.equal(await db.semesterPlacement.count({ where: { ...input, studentId } }), 1);
    });

    void it("keeps the entry and warns when the contract is lost after the publication", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Contrato perdido");
      const id = await propose(scope, { studentId });
      const draft = await rowOf(scope, studentId);
      assert.deepEqual(draft?.warnings, []);
      assert.equal(await publish(scope, { id }), 1);
      await db.contract.deleteMany({ where: { studentId } });
      const row = await rowOf(scope, studentId);
      assert.deepEqual(row?.blockers, []);
      assert.deepEqual(row.warnings, ["Sem contrato vigente"]);
      assert.ok(row.publishedAt);
    });

    void it("holds only the lead that cannot enroll yet, with the reason", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Interessado");
      const classmate = await scope.student("Colega");
      await propose(scope, { studentId });
      const ready = await propose(scope, { studentId: classmate });
      const lead = await db.admissionCandidate.create({
        data: {
          fullName: `${config.prefix}Interessado`,
          phone: "11999990489",
          status: "WAITING",
          stageId: scope.firstId,
          studentId,
          recordedById: admin.id,
        },
      });
      const blockersWith = async (
        data: Prisma.AdmissionCandidateUncheckedUpdateInput,
      ): Promise<string[] | undefined> => {
        await db.admissionCandidate.update({ where: { id: lead.id }, data });
        const row = await rowOf(scope, studentId);
        return row?.blockers;
      };
      try {
        assert.deepEqual(await blockersWith({}), [
          "Confirme a experiência e o estágio no cadastro do lead",
        ]);
        assert.deepEqual(await blockersWith({ englishExperience: "SOME" }), [
          "Conclua o nivelamento e registre o estágio antes da matrícula",
        ]);
        assert.deepEqual(
          await blockersWith({ englishExperience: "NONE", contactRole: "GUARDIAN" }),
          ["Informe nome e telefone ou e-mail do responsável para matricular o menor"],
        );
        assert.equal(await publish(scope, { id: ready }), 1);
        const guardian = await db.guardian.create({
          data: { fullName: `${config.prefix}Mãe`, phone: "11999990488" },
        });
        await db.student.update({ where: { id: studentId }, data: { guardianId: guardian.id } });
        assert.deepEqual(await blockersWith({}), []);
      } finally {
        await db.admissionCandidate.delete({ where: { id: lead.id } });
      }
    });

    void it("publishes without a contract and keeps it pending", async () => {
      const scope = await scene(today);
      const studentId = await scope.student("Sem contrato");
      await db.contract.deleteMany({ where: { studentId } });
      const id = await propose(scope, { studentId });
      const draft = await rowOf(scope, studentId);
      assert.deepEqual(draft?.blockers, []);
      assert.deepEqual(draft.warnings, ["Sem contrato vigente"]);
      assert.equal(await publish(scope, { id }), 1);
      const published = await rowOf(scope, studentId);
      assert.deepEqual(published?.blockers, []);
      assert.deepEqual(published.warnings, ["Sem contrato vigente"]);
      const person = await personOf(scope, studentId);
      assert.ok(person?.gaps.includes("Contrato não registrado"));
      // Outside the formation the contract is still required.
      const other = await scope.student("Matrícula direta");
      await db.contract.deleteMany({ where: { studentId: other } });
      await assert.rejects(
        scope.api.enrollment.create({ studentId: other, classId: scope.regular.id }),
        /contrato ativo/,
      );
    });
  });

void it("keeps the entry date when only the registration goes on, and tells it to the contract", async () => {
  const scope = await scene(MOMENTS[0].today);
  const studentId = await scope.student("Data mantida");
  const planId = scope.plans.get("first")!;
  const placement = {
    semesterId: scope.semesterId,
    studentId,
    planId,
    stageId: scope.firstId,
    sourceProgressId: null,
    mode: "ENTRY" as const,
  };
  const { id } = await scope.service.savePlacement({
    ...placement,
    effectiveDate: "2091-09-10",
  });
  const pending = await scope.api.students.pendingActions({ id: studentId });
  assert.equal(pending.firstEntryOn, "2091-09-10");
  const resume = async (values: { planId: string | null }): Promise<string | undefined> => {
    await scope.api.students.resumeIntake({
      studentId,
      contact: {
        fullName: `${config.prefix}Data mantida`,
        phone: "11999990487",
        birthDate: new Date("2000-01-01"),
        documentType: "RG",
        documentNumber: "RG teste 489",
      },
      entryPeriod: "NEXT",
      stageId: scope.firstId,
      classId: null,
      contract: null,
      allowPending: true,
      ...values,
    });
    const row = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
    return row.effectiveDate?.toISOString().slice(0, 10);
  };
  assert.equal(await resume({ planId }), "2091-09-10");
  // Another class is another entry, so its own first day applies.
  assert.equal(await resume({ planId: scope.plans.get("second")! }), "2091-08-01");
  // Who already studies here is not starting, whatever the next proposal says.
  await scope.enroll(studentId);
  const studying = await scope.api.students.pendingActions({ id: studentId });
  assert.equal(studying.firstEntryOn, null);
});

void it("asks for a contract to transfer into another semester outside the formation", async () => {
  const scope = await scene("2091-07-10");
  const studentId = await scope.student("Outro semestre");
  await db.contract.deleteMany({ where: { studentId } });
  const enrollmentId = await scope.enroll(studentId);
  const later = await createPersonalizedClassFor(config, {
    code: "semestre-seguinte",
    semesterId: scope.semesterId,
  });
  await assert.rejects(
    scope.api.enrollment.transfer({
      enrollmentId,
      targetClassId: later.id,
      entryDate: new Date("2091-08-01"),
    }),
    /contrato ativo na data de entrada/,
  );
});

void it("lists the second course that preparing a semester under way leaves behind", async () => {
  const scope = await scene(UNDER_WAY);
  const studentId = await scope.student("Dois cursos");
  const id = await propose(scope, { studentId });
  await publish(scope, { id });
  const none = await scope.service.leftOut({ semesterId: scope.semesterId });
  assert.deepEqual(none, []);
  const { trackId } = await db.stage.findUniqueOrThrow({ where: { id: scope.firstId } });
  const { productLineId } = await db.track.findUniqueOrThrow({ where: { id: trackId } });
  const track = await db.track.create({
    data: {
      name: `${config.prefix}Outra trilha`,
      productLineId,
      stages: { create: { name: "Outro curso", internalCode: "OUT489", sequence: 1 } },
    },
    include: { stages: true },
  });
  const other = await createPersonalizedClassFor(config, {
    code: "outro-curso",
    semesterId: scope.previousId,
  });
  const enrollmentId = await scope.enroll(studentId, {
    classId: other.id,
    stageId: track.stages[0]!.id,
  });
  await scope.service.prepare({ semesterId: scope.semesterId });
  const [left, ...rest] = await scope.service.leftOut({ semesterId: scope.semesterId });
  assert.equal(rest.length, 0);
  assert.equal(left?.enrollmentId, enrollmentId);
  assert.match(left.reason, /outro curso não foi trazido/);
});

/** Published and attending, then the enrollment is closed by hand. */
async function closedAfterPublication(
  scope: Scene,
  suffix: string,
): Promise<{ studentId: string; id: string; enrollmentId: string }> {
  const studentId = await scope.student(suffix);
  const id = await propose(scope, { studentId });
  await publish(scope, { id });
  const placement = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
  await scope.api.enrollment.close({
    enrollmentId: placement.enrollmentId ?? "",
    reason: "DROPPED",
    effectiveDate: new Date(scope.today),
  });
  return { studentId, id, enrollmentId: placement.enrollmentId ?? "" };
}

void it("takes back in who left the semester, keeping the enrollment that ended", async () => {
  const scope = await scene(UNDER_WAY);
  const { studentId, id, enrollmentId } = await closedAfterPublication(scope, "Volta");
  const exit = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } });
  assert.equal(await personOf(scope, studentId), undefined);
  const offered = await search(scope, "Volta");
  assert.deepEqual(
    offered.rows.map((row) => row.id),
    [studentId],
  );

  assert.equal(await propose(scope, { studentId, plan: "second" }), id);
  const row = await rowOf(scope, studentId);
  assert.equal(row?.mode, "ENTRY");
  assert.equal(row.publishedAt, null);
  assert.equal(row.enrollmentId, null);
  const placed = await search(scope, "Volta");
  assert.deepEqual(placed.rows, []);
  await publish(scope, { id, plan: "second" });

  // The enrollment that ended is the record of the exit: nothing about it changes.
  assert.deepEqual(await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } }), exit);
  assert.equal(exit.exitReason, "DROPPED");
  assert.equal(
    await db.enrollment.count({ where: { studentId, exitDate: null, deletedAt: null } }),
    1,
  );
  const revisions = await db.semesterPlacementRevision.findMany({
    where: { placementId: id },
    orderBy: { version: "asc" },
  });
  assert.deepEqual(
    revisions.map((revision) => revision.action),
    ["PROPOSED", "PUBLISHED", "REVISED", "PUBLISHED"],
  );
});

void it("moves someone whose enrollment ended as a new entry, here or into the next semester", async () => {
  const scope = await scene(UNDER_WAY);
  const later = await db.period.create({
    data: {
      name: `${config.prefix}2092.1`,
      startDate: new Date("2092-02-01"),
      endDate: new Date("2092-06-30"),
    },
  });
  const target = await scope.service.savePlan({
    semesterId: later.id,
    scheduleType: "PERSONALIZED",
    format: "IN_PERSON",
    sharedStageId: null,
    teacherId: config.teacherId,
    slots: [{ weekday: "FRIDAY", startTime: "09:00", endTime: "10:00" }],
  });
  const here = await closedAfterPublication(scope, "Aqui");
  const ahead = await closedAfterPublication(scope, "Adiante");
  const version = async (id: string): Promise<number> => {
    const row = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
    return row.version;
  };
  await scope.service.move({
    semesterId: scope.semesterId,
    planId: scope.plans.get("second")!,
    effectiveDate: scope.today,
    selections: [{ id: here.id, version: await version(here.id) }],
  });
  const moved = await rowOf(scope, here.studentId);
  assert.equal(moved?.mode, "ENTRY");
  assert.equal(moved.publishedAt, null);
  assert.equal(moved.planId, scope.plans.get("second")!);

  await scope.service.move({
    semesterId: scope.semesterId,
    targetSemesterId: later.id,
    planId: target.id,
    effectiveDate: "2092-02-01",
    selections: [{ id: ahead.id, version: await version(ahead.id) }],
  });
  const created = await db.semesterPlacement.findFirstOrThrow({
    where: { semesterId: later.id, studentId: ahead.studentId },
  });
  assert.equal(created.mode, "ENTRY");
  assert.equal(created.sourceEnrollmentId, null);
});

void it("keeps on the board who was transferred outside the formation", async () => {
  const scope = await scene(UNDER_WAY);
  const studentId = await scope.student("Transferido");
  const id = await propose(scope, { studentId });
  await publish(scope, { id });
  const placement = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
  const other = await createPersonalizedClassFor(config, {
    code: "other",
    semesterId: scope.semesterId,
  });
  await db.$transaction([
    db.pedagogicalProgress.updateMany({
      where: { enrollmentId: placement.enrollmentId ?? "" },
      data: { endDate: new Date(scope.today), endReason: "TRANSFERRED" },
    }),
    db.enrollment.update({
      where: { id: placement.enrollmentId ?? "" },
      data: { exitDate: new Date(scope.today), exitReason: "TRANSFERRED" },
    }),
  ]);
  const enrollmentId = await scope.enroll(studentId, { classId: other.id, entry: scope.today });
  const kept = await personOf(scope, studentId);
  assert.equal(kept?.id, id);
  await scope.service.move({
    semesterId: scope.semesterId,
    planId: scope.plans.get("second")!,
    effectiveDate: scope.today,
    selections: [{ id, version: placement.version }],
  });
  const moved = await rowOf(scope, studentId);
  assert.equal(moved?.sourceEnrollmentId, enrollmentId);
  assert.equal(moved.mode, "CONTINUE");
});
