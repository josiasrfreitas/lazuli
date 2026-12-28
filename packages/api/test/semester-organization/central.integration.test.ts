import { TRPCError } from "@trpc/server";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { db } from "@lazuli/db";
import { createCaller, type StaffUser } from "@lazuli/api";

import { entryState } from "../../src/semester-organization/central/people.js";
void test("entry requires both payments and signature", () => {
  assert.equal(entryState(["paid", "paid", "signed"]), "ready");
  assert.equal(entryState(["paid", "dated", "signed"]), "dated");
  assert.equal(entryState(["paid", "paid", "unknown"]), "unknown");
  assert.equal(entryState(["overdue", "paid", "unknown"]), "overdue");
});
const now = new Date("2097-04-15T15:00:00Z");
const ONE_MINUTE_MS = 60_000;
const day = (month: string): Date => new Date("2097-" + month + "T00:00:00Z");
const key = randomUUID();
const actor = {
  id: randomUUID(),
  name: "Central",
  email: key + "@example.test",
  role: "ADMIN" as const,
  isEnabled: true,
};
const caller = (
  role: StaffUser["role"] = "ADMIN",
): ReturnType<typeof createCaller>["semesterOrganization"]["central"] =>
  createCaller({ db, staffUser: { ...actor, role }, now }).semesterOrganization.central;
const otherTrackId = randomUUID();
const source = randomUUID(),
  semesterId = randomUUID(),
  productLineId = randomUUID(),
  trackId = randomUUID(),
  stageId = randomUUID(),
  nextId = randomUUID();
const scope = { semesterId };
const roomIds = Array.from({ length: 60 }, () => randomUUID());
const classes = roomIds.map(() => randomUUID());
const ids = Array.from({ length: 700 }, (_value, index) => ({
  id: randomUUID(),
  studentId: randomUUID(),
  enrollmentId: randomUUID(),
  progressId: randomUUID(),
  index,
}));
const selected = (index: number, version = 1): { id: string; version: number } => ({
  id: ids[index]!.id,
  version,
});

async function clean(): Promise<void> {
  const studentId = { in: ids.map((row) => row.studentId) };
  await db.activityEvent.deleteMany({ where: { actorId: actor.id } });
  await db.centralCheck.deleteMany({ where: scope });
  await db.centralSettings.deleteMany({ where: scope });
  await db.semesterPlacementRevision.deleteMany({ where: { placement: scope } });
  await db.semesterPlacement.deleteMany({ where: scope });
  await db.attendance.deleteMany({ where: { enrollment: { studentId } } });
  await db.classSession.deleteMany({ where: { classId: { in: classes } } });
  await db.semesterClassPlan.deleteMany({ where: scope });
  await db.$transaction(async (db) => {
    await db.pedagogicalProgress.deleteMany({ where: { enrollment: { studentId } } });
    await db.enrollment.deleteMany({ where: { studentId } });
  });
  await db.assessmentGrade.deleteMany({ where: { assessment: { studentId } } });
  await db.stageAssessment.deleteMany({ where: { studentId } });
  await db.note.deleteMany({ where: { studentId } });
  await db.installment.deleteMany({ where: { orderId: key } });
  await db.order.deleteMany({ where: { id: key } });
  await db.contract.deleteMany({ where: { payerId: key } });
  await db.payer.deleteMany({ where: { id: key } });
  await db.student.deleteMany({ where: { id: studentId } });
  await db.class.deleteMany({ where: { semesterId: source } });
  await db.period.deleteMany({ where: { id: { in: [source, semesterId] } } });
  await db.stage.deleteMany({ where: { trackId: { in: [trackId, otherTrackId] } } });
  await db.track.deleteMany({ where: { id: { in: [trackId, otherTrackId] } } });
  await db.productLine.deleteMany({ where: { id: productLineId } });
  await db.user.deleteMany({ where: { id: actor.id } });
}
async function seedAcademics(): Promise<void> {
  const sessions = await db.classSession.createManyAndReturn({
    data: ["03-01", "03-08", "03-15", "03-22"].map((date) => ({
      classId: classes[12]!,
      date: day(date),
      startTime: new Date("1970-01-01T14:00Z"),
      endTime: new Date("1970-01-01T15:00Z"),
      attendanceConfirmedAt: day(date),
    })),
  });
  // These students share the same source class.
  for (const [index, present, score] of [
    [12, 2, 61],
    [70, 3, 60],
    [128, 4, 59],
  ] as const) {
    const student = ids[index]!;
    await db.attendance.createMany({
      data: sessions.map((session, index) => ({
        enrollmentId: student.enrollmentId,
        classSessionId: session.id,
        status: index < present ? ("PRESENT" as const) : ("ABSENT" as const),
      })),
    });
    const assessment = await db.stageAssessment.create({
      data: {
        studentId: student.studentId,
        stageId,
        startedOn: day("03-01"),
        createdById: actor.id,
        grades: {
          create: (["BLOCK_ONE", "BLOCK_TWO"] as const).map((phase) => ({
            phase,
            competence: "ORAL" as const,
            score,
            assessedOn: day("03-22"),
            recordedById: actor.id,
          })),
        },
      },
    });
    await db.pedagogicalProgress.update({
      where: { id: student.progressId },
      data: { assessmentId: assessment.id },
    });
  }
}

async function seed(): Promise<void> {
  await db.user.create({ data: actor });
  await db.period.createMany({
    data: [
      { id: source, name: key + "1", startDate: day("02-01"), endDate: day("06-30") },
      { id: semesterId, name: key + "2", startDate: day("08-01"), endDate: day("12-31") },
    ],
  });
  await db.productLine.create({
    data: {
      id: productLineId,
      key,
      name: key,
      tracks: {
        create: {
          id: trackId,
          name: key,
          stages: {
            create: [
              { id: stageId, name: "A", internalCode: "A", sequence: 1 },
              { id: nextId, name: "B", internalCode: "B", sequence: 2 },
            ],
          },
        },
      },
    },
  });
  await db.class.createMany({
    data: classes.map((id, index) => ({
      id,
      semesterId: source,
      internalCode: key + index,
      teacherId: actor.id,
      scheduleType: "REGULAR" as const,
      format: "IN_PERSON" as const,
      sharedStageId: index === 59 ? nextId : stageId,
      year: 2097,
      capacity: 25,
      portalClassName: "Sala " + index,
    })),
  });
  await db.semesterClassPlan.createMany({
    data: roomIds.map((id, index) => ({
      id,
      semesterId,
      name: "Sala " + index,
      sourceClassId: classes[index]!,
      sharedStageId: index === 59 ? stageId : nextId,
      scheduleType: index === 58 ? ("VIP" as const) : ("REGULAR" as const),
      format: "IN_PERSON" as const,
      slots: [],
      recordedById: actor.id,
    })),
  });
  await db.student.createMany({
    data: ids.map((row) => ({ id: row.studentId, fullName: key + row.index })),
  });
  await db.$transaction(async (db) => {
    await db.enrollment.createMany({
      data: ids.map((row) => ({
        id: row.enrollmentId,
        studentId: row.studentId,
        classId: classes[row.index === 699 ? 59 : row.index % 58]!,
        entryDate: day(row.index === 0 ? "03-01" : "02-01"),
      })),
    });
    await db.pedagogicalProgress.createMany({
      data: ids.map((row) => ({
        id: row.progressId,
        enrollmentId: row.enrollmentId,
        stageId: row.index === 699 ? nextId : stageId,
        startDate: day(row.index === 0 ? "03-01" : "02-01"),
      })),
    });
  });
  await db.note.create({
    data: {
      studentId: ids[0]!.studentId,
      authorId: actor.id,
      occurredAt: now,
      subject: "PERSONAL",
      body: "texto privado",
    },
  });
  await db.payer.create({ data: { id: key, name: key } });
  await db.contract.create({
    data: {
      payerId: key,
      studentId: ids[1]!.studentId,
      durationMonths: 12,
      startsOn: new Date("2096-04-01"),
      endsOn: day("03-31"),
      agreedOn: new Date("2096-03-30"),
      orders: {
        create: {
          id: key,
          kind: "TUITION",
          principalAmountCents: 10000,
          startDate: day("03-01"),
          dueDay: 1,
          installments: {
            create: { amountCents: 10000, dueDate: day("03-01"), sequenceNumber: 1 },
          },
        },
      },
    },
  });
  await db.contract.createMany({
    data: [2, 3, 699].map((index) => ({
      payerId: key,
      studentId: ids.at(index)!.studentId,
      durationMonths: index === 2 ? 6 : null,
      startsOn: new Date("2096-04-01"),
      endsOn: day("03-31"),
      agreedOn: new Date("2096-03-30"),
    })),
  });
  await db.semesterPlacement.createMany({
    data: ids.map((row) => ({
      id: row.id,
      studentId: row.studentId,
      sourceEnrollmentId: row.enrollmentId,
      sourceProgressId: row.progressId,
      semesterId,
      trackId,
      stageId: nextId,
      planId: roomIds[row.index % 58]!,
      recordedById: actor.id,
      mode: "ADVANCE" as const,
      exitRiskActive: row.index === 0,
      continuityReason: row.index === 0 ? "STAY importado" : null,
    })),
  });
}

void test("central reads 700 students, protects scope and keeps changes atomic", async (context) => {
  context.after(clean);
  await seed();
  const api = caller();
  await context.test("no academic records leave unrelated gaps intact", async () => {
    const empty = await api.board(scope);
    assert.equal(empty.hasAcademicData, false);
    const current = empty.people.find((row) => row.id === selected(0).id)!;
    assert.ok(current.gaps.includes("Motivo do risco não informado"));
    assert.ok(!current.gaps.includes("Sem nota"));
    assert.ok(!current.gaps.includes("Sem frequência"));
  });
  await seedAcademics();
  await assert.rejects(caller("TEACHER").board(scope), { code: "FORBIDDEN" });
  await assert.rejects(
    caller("TEACHER").decide({ ...scope, selection: [selected(0)], action: "confirm" }),
    { code: "FORBIDDEN" },
  );
  const started = performance.now();
  const board = await api.board(scope);
  context.diagnostic(
    "700 students, 60 rooms: " +
      Math.round(performance.now() - started) +
      " ms, " +
      Buffer.byteLength(JSON.stringify(board)) +
      " bytes",
  );
  assert.equal(board.hasAcademicData, true);
  const missing = board.people.find((row) => row.id === selected(186).id)!;
  assert.ok(missing.gaps.includes("Sem nota"));
  assert.ok(missing.gaps.includes("Sem frequência"));
  assert.equal(board.people.length, 700);
  assert.equal(board.rooms.length, 60);
  const academicResult = (
    index: number,
  ): Pick<(typeof board.people)[number], "grade" | "attendance" | "hold"> => {
    const { attendance, grade, hold } = board.people.find(
      (candidate) => candidate.id === selected(index).id,
    )!;
    return { attendance, grade, hold };
  };
  assert.deepEqual(academicResult(12), { attendance: 0.5, grade: 61, hold: ["Frequência"] });
  assert.deepEqual(academicResult(70), { attendance: 0.75, grade: 60, hold: [] });
  assert.deepEqual(academicResult(128), { attendance: 1, grade: 59, hold: ["Nota"] });
  assert.deepEqual(academicResult(186), { attendance: null, grade: null, hold: [] });
  const person = board.people.find((row) => row.id === selected(0).id)!;
  assert.equal(person.confirmation, null);
  await context.test("exit flow and private notes", async () => {
    assert.equal(person.exitFlow, "central");
    const atStart = createCaller({ db, staffUser: actor, now: new Date("2097-08-01T03:00:00Z") })
      .semesterOrganization.central;
    const atStartDetail = await atStart.person({ ...scope, id: person.id });
    assert.equal(atStartDetail.person.exitFlow, "enrollment");
    await assert.rejects(
      atStart.decide({
        ...scope,
        action: "exit",
        selection: [selected(7)],
        reason: "Mudança",
        lastDay: "2097-08-01",
        pending: "",
        signed: false,
      }),
      { code: "BAD_REQUEST", message: /matrícula do aluno/ },
    );
    const unchanged = await db.semesterPlacement.findUniqueOrThrow({
      where: { id: selected(7).id },
    });
    assert.equal(unchanged.declinedAt, null);
    assert.equal(person.noteCount, 1);
    assert.equal(JSON.stringify(board).includes("texto privado"), false);
  });
  const overdue = board.people.find((candidate) => candidate.id === selected(1).id)!;
  await context.test(
    "renewal ignores recorded duration and preserves final-stage decisions",
    () => {
      const renewals = new Map(board.people.map((row) => [row.id, row.renewal]));
      assert.equal(renewals.get(selected(2).id), "presumed");
      assert.equal(renewals.get(selected(3).id), "presumed");
      assert.equal(renewals.get(selected(699).id), "decision");
    },
  );
  await context.test("renewal and contract signature", async () => {
    assert.equal(overdue.renewal, "presumed");
    assert.equal(overdue.finance?.lateInstallment, true);
    assert.equal(overdue.finance?.signature.state, "unknown");
    assert.equal(overdue.exit, null);
    assert.equal(overdue.gaps.includes("Sem resposta da escola"), false);
    const overdueDetail = await api.person({ ...scope, id: overdue.id });
    assert.equal(overdueDetail.awaitingSchoolResponse, true);
    // The same enrollment the student's own page reads, and nothing for who may not see contracts.
    const ledger = await createCaller({ db, staffUser: actor, now }).finance.studentLedger({
      studentId: overdue.studentId,
    });
    const told = overdueDetail.enrollment;
    assert.ok(ledger.enrollments.some(({ id }) => id === (told?.current ?? told?.last)?.id));
    const hidden = await caller("SECRETARY").person({ ...scope, id: overdue.id });
    assert.equal(hidden.enrollment, null);
    const personDetail = await api.person({ ...scope, id: person.id });
    assert.equal(personDetail.awaitingSchoolResponse, false);
    const signature = {
      contractId: overdue.finance.contractId!,
      version: 0,
      signedOn: "2097-04-14",
    };
    const finance = createCaller({ db, staffUser: actor, now }).finance;
    await assert.rejects(
      createCaller({
        db,
        staffUser: { ...actor, role: "SECRETARY" },
        now,
      }).finance.setContractSignature(signature),
      { code: "FORBIDDEN" },
    );
    await assert.rejects(finance.setContractSignature({ ...signature, signedOn: "2097-04-16" }), {
      code: "BAD_REQUEST",
    });
    const signed = await finance.setContractSignature(signature);
    assert.equal(signed.recordedBy?.id, actor.id);
    assert.equal(signed.date, signature.signedOn);
    const signedBoard = await api.board(scope);
    assert.deepEqual(
      signedBoard.people.find((candidate) => candidate.id === overdue.id)?.finance?.signature,
      signed,
    );
    await assert.rejects(finance.setContractSignature({ ...signature, signedOn: null }), {
      code: "CONFLICT",
    });
    const undone = await finance.setContractSignature({
      ...signature,
      version: signed.version,
      signedOn: null,
    });
    assert.equal(undone.state, "unknown");
    assert.equal(undone.recordedBy, null);
    assert.equal(
      await db.activityEvent.count({
        where: { actorId: actor.id, subjectId: signature.contractId },
      }),
      2,
    );
  });
  await context.test("restricted access and initial balance", async () => {
    const restricted = await caller("SECRETARY").board(scope);
    assert.equal(restricted.people.find((candidate) => candidate.id === person.id)?.noteCount, 0);
    assert.equal(
      restricted.people.find((candidate) => candidate.id === person.id)?.riskActive,
      true,
    );
    assert.equal(
      restricted.people.find((candidate) => candidate.id === overdue.id)?.financeGap,
      "Acesso financeiro restrito",
    );
    assert.equal(restricted.people.find((candidate) => candidate.id === overdue.id)?.finance, null);
    const progressDetail = await api.person({ ...scope, id: person.id });
    assert.equal(progressDetail.progress.length, 1);
    const roomDetail = await api.room({ ...scope, roomId: roomIds[0]! });
    assert.ok(roomDetail.people.some((candidate) => candidate.id === person.id));
    assert.equal(person.grade, null);
    assert.equal(person.attendance, null);
    assert.equal(person.financeGap, "Contrato não registrado");
    assert.equal(person.hold.length, 1);
    assert.deepEqual(person.hold, ["Risco informado pela equipe"]);
    assert.ok(person.gaps.includes("Motivo do risco não informado"));
    assert.equal(board.balance.balance?.started, 699);
    assert.equal(board.balance.balance?.joined, 1);
    assert.equal(board.balance.balance?.forecast, 700);
    assert.equal(board.settings.criteria.installment, "off");
  });
  const confirm = { ...scope, action: "confirm" as const, selection: [selected(0)] };
  await context.test("atomic confirmation and saved balance", async () => {
    const results = await Promise.allSettled([api.decide(confirm), api.decide(confirm)]);
    assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
    const rejected = results.find((result) => result.status === "rejected");
    assert.ok(rejected);
    assert.ok(rejected.reason instanceof TRPCError);
    assert.equal(rejected.reason.code, "CONFLICT");
    const confirmed = await db.semesterPlacement.findUniqueOrThrow({ where: { id: person.id } });
    assert.equal(confirmed.confirmedById, actor.id);
    assert.deepEqual(confirmed.confirmedAt, now);
    assert.equal(confirmed.publishedAt, null);
    await assert.rejects(api.decide({ ...confirm, selection: [selected(1), selected(0)] }), {
      code: "CONFLICT",
    });
    assert.equal(
      await db.semesterPlacement.count({ where: { semesterId, confirmedAt: { not: null } } }),
      1,
    );
    const saved = await api.check({ ...scope, selection: [selected(1), selected(2)] });
    assert.equal(saved.balance?.confirmed, 3);
    assert.deepEqual(
      saved.changes.map(({ version }) => version),
      [2, 2],
    );
    await api.decide({ ...scope, action: "undo", selection: saved.changes });
    assert.equal(
      await db.semesterPlacement.count({ where: { semesterId, confirmedAt: { not: null } } }),
      1,
    );
    await api.decide({ ...scope, action: "confirm", selection: [selected(1, 3), selected(2, 3)] });
    const again = await api.check(scope);
    assert.deepEqual(again.changes, []);
    assert.equal(again.balance?.confirmed, 3);
    const recorded = await api.checks(scope);
    assert.equal(recorded.length, 2);
    await api.decide({ ...scope, action: "unconfirm", selection: [selected(0, 2)] });
    const checks = await api.checks(scope);
    assert.equal(checks[0]!.balance?.confirmed, 3);
  });
  const move = {
    ...scope,
    action: "move" as const,
    selection: [selected(3), selected(4)],
    planId: roomIds[58]!,
    planVersion: 1,
  };
  await context.test("moves and exits", async () => {
    await assert.rejects(api.decide(move), { code: "BAD_REQUEST" });
    await assert.rejects(api.decide({ ...move, planId: roomIds[59]! }), { code: "BAD_REQUEST" });
    // Rooms hold twelve people each, and 25 seats are a reference, not a block.
    const crowd = ids.filter(({ index }) => index < 690 && [10, 11].includes(index % 58));
    const over = await api.decide({
      ...move,
      planId: roomIds[12]!,
      selection: crowd.map(({ index }) => selected(index)),
    });
    const { rooms } = await api.board(scope);
    const crowded = rooms.find(({ id }) => id === roomIds[12]);
    assert.ok(crowded && crowded.taken > crowded.capacity);
    assert.equal(crowded.vacant, 0);
    await api.decide({ ...scope, action: "undoMove", selection: over });
    const changed = await api.decide({ ...move, planId: roomIds[5]! });
    const outgoing = await api.preview({
      ...scope,
      roomIds: [roomIds[3]!],
      studentIds: [ids[3]!.studentId],
    });
    assert.equal(outgoing.balance?.movedOut, 1);
    const incoming = await api.preview({
      ...scope,
      roomIds: [roomIds[5]!],
      studentIds: [ids[3]!.studentId],
    });
    assert.equal(incoming.balance?.movedIn, 1);
    await api.decide({ ...scope, action: "undoMove", selection: changed });
    const restored = await db.semesterPlacement.findUniqueOrThrow({
      where: { id: selected(3).id },
    });
    assert.equal(restored.planId, roomIds[3]);
    await assert.rejects(api.decide({ ...confirm, selection: [selected(699)] }), {
      code: "BAD_REQUEST",
    });
    await api.decide({ ...scope, action: "finish", selection: [selected(699)] });
    await api.decide({
      ...scope,
      action: "exit",
      selection: [selected(6)],
      reasonCode: "OTHER",
      reason: "Mudança",
      lastDay: "2097-06-30",
      pending: "Livro",
      informedBy: "  ",
      signed: false,
    });
    const after = await api.preview(scope);
    assert.equal(after.balance?.forecast, 698);
    assert.equal(after.balance?.leaving, 1);
    assert.equal(after.balance?.finishing, 1);
  });
  const organization = createCaller({ db, staffUser: actor, now }).semesterOrganization;
  await context.test("risk and resolution", async () => {
    const risk = {
      ...scope,
      id: selected(9).id,
      kind: "RISK" as const,
      eventId: randomUUID(),
      narrative: "Mudança de horário",
    };
    await organization.recordCase(risk);
    await organization.recordCase(risk);
    const flaggedDetail = await api.person({ ...scope, id: risk.id });
    const flagged = flaggedDetail.person;
    assert.equal(flagged.riskActive, true);
    assert.equal(flagged.gaps.includes("Motivo do risco não informado"), false);
    const resolve = {
      ...scope,
      id: risk.id,
      eventId: randomUUID(),
      kind: "REVIEW" as const,
      reassessment: "RESOLVED" as const,
      version: flagged.version,
    };
    await assert.rejects(organization.recordCase({ ...resolve, version: 1 }), { code: "CONFLICT" });
    // The resolution comes after the risk; the same instant would leave their order to the IDs.
    const later = new Date(now.getTime() + ONE_MINUTE_MS);
    await createCaller({ db, staffUser: actor, now: later }).semesterOrganization.recordCase(
      resolve,
    );
    const resolvedDetail = await api.person({ ...scope, id: risk.id });
    assert.equal(resolvedDetail.person.riskActive, false);
    const history = await organization.caseHistory({ id: risk.id });
    assert.deepEqual(
      history.filter(({ kind }) => ["RISK", "REVIEW"].includes(kind)).map(({ id }) => id),
      [resolve.eventId, risk.eventId],
    );
    assert.equal(history.find((event) => event.id === risk.eventId)?.narrative, risk.narrative);
    assert.equal(history.find((event) => event.id === risk.eventId)?.verbalReport, null);
    assert.equal(history.find((event) => event.id === resolve.eventId)?.reassessment, "RESOLVED");
  });
  await context.test("preparation preserves decisions", async () => {
    await db.classScheduleSlot.createMany({
      data: [0, 3, 6].map((index) => ({
        classId: classes[index]!,
        weekday: "MONDAY" as const,
        startTime: new Date("1970-01-01T10:00Z"),
        endTime: new Date("1970-01-01T11:00Z"),
      })),
    });
    await api.decide({ ...move, selection: [selected(3, 3)], planId: roomIds[5]! });
    await db.semesterPlacement.update({
      where: { id: person.id },
      data: {
        continuity: "STAY",
        revisions: {
          create: {
            action: "IMPORT",
            version: 1,
            snapshot: { continuity: "STAY" },
            recordedById: actor.id,
          },
        },
      },
    });
    // One missing proposal proves prepare actually traverses the source roster.
    await db.semesterPlacement.delete({ where: { id: selected(58).id } });
    assert.deepEqual(await organization.prepare(scope), { plans: 0, students: 1 });
    assert.deepEqual(await organization.prepare(scope), { plans: 0, students: 0 });
    assert.equal(await db.semesterClassPlan.count({ where: scope }), 60);
    assert.equal(await db.semesterPlacement.count({ where: scope }), 700);
    const refreshed = await api.board(scope);
    const leaving = refreshed.people.find((candidate) => candidate.id === selected(6).id)!;
    assert.equal(leaving.exit?.informedBy, null);
    assert.equal(leaving.exit?.reasonCode, "OTHER");
    const revision = await db.semesterPlacementRevision.findFirstOrThrow({
      where: { placementId: leaving.id, action: "CENTRAL_exit" },
    });
    assert.partialDeepStrictEqual(revision.snapshot, { exitReasonCode: "OTHER" });
    assert.deepEqual(leaving.gaps, []);
    assert.equal(
      refreshed.people.find((candidate) => candidate.id === selected(3).id)?.roomId,
      roomIds[5],
    );
    assert.equal(
      refreshed.people.find((candidate) => candidate.id === selected(6).id)?.exit?.reason,
      "Mudança",
    );
    assert.equal(
      refreshed.people.find((candidate) => candidate.id === person.id)?.confirmation,
      null,
    );
    const prepared = await db.semesterPlacement.findUniqueOrThrow({ where: { id: person.id } });
    assert.equal(prepared.continuity, "STAY");
  });
  await context.test(
    "completes an imported exit before the semester without replacing omitted data",
    async () => {
      const { id } = selected(25);
      await db.semesterPlacement.update({ where: { id }, data: { declinedAt: now } });
      const complete = {
        ...scope,
        action: "completeExit" as const,
        selection: [selected(25)],
        signed: false,
      };
      const started = createCaller({ db, staffUser: actor, now: new Date("2097-08-01T03:00:00Z") });
      await assert.rejects(started.semesterOrganization.central.decide(complete), {
        code: "BAD_REQUEST",
      });
      const selection = await api.decide({
        ...complete,
        reasonCode: "FINANCIAL",
        lastDay: "2097-06-30",
        pending: "",
        informedBy: "Equipe",
      });
      const detail = await api.person({ ...scope, id });
      assert.deepEqual(detail.person.gaps, []);
      assert.equal(detail.person.exit?.reasonCode, "FINANCIAL");
      assert.equal(detail.person.exit?.reason, null);
      const edited = await api.decide({
        ...scope,
        action: "completeExit",
        selection,
        reason: "Mudança",
      });
      const updated = await api.person({ ...scope, id });
      assert.deepEqual(updated.person.exit, { ...detail.person.exit, reason: "Mudança" });
      await assert.rejects(api.decide({ ...scope, action: "undo", selection }), {
        code: "CONFLICT",
      });
      const restored = await api.decide({ ...scope, action: "undo", selection: edited });
      const reverted = await api.person({ ...scope, id });
      assert.deepEqual(reverted.person.exit, detail.person.exit);
      await api.decide({ ...scope, action: "undoExit", selection: restored });
      const row = await db.semesterPlacement.findUniqueOrThrow({ where: { id } });
      assert.equal(row.exitReasonCode, null);
      assert.equal(row.declinedReason, null);
    },
  );
  const roundTrip = async (command: Parameters<typeof api.decide>[0]): Promise<void> => {
    const where = { id: command.selection[0]!.id };
    const before = await db.semesterPlacement.findUniqueOrThrow({ where });
    const selection = await api.decide(command);
    await api.decide({ ...scope, action: "undo", selection });
    const after = await db.semesterPlacement.findUniqueOrThrow({ where });
    assert.deepEqual(after, { ...before, updatedAt: after.updatedAt, version: before.version + 2 });
    await assert.rejects(api.decide({ ...scope, action: "undo", selection }), { code: "CONFLICT" });
    assert.deepEqual(await db.semesterPlacement.findUniqueOrThrow({ where }), after);
  };
  await context.test(
    "undo restores confirmation, pending class closure and the prior stage",
    async () => {
      await roundTrip({ ...confirm, selection: [selected(26)] });
      const selection = await api.decide({ ...confirm, selection: [selected(27)] });
      await roundTrip({
        ...scope,
        selection,
        action: "exit",
        reasonCode: "OTHER",
        lastDay: "2097-06-30",
        pending: "",
        signed: true,
      });
      const finished = await api.decide({
        ...scope,
        action: "undoExit",
        selection: [selected(699, 2)],
      });
      await roundTrip({ ...scope, selection: finished, action: "finish" });
      await db.semesterPlacement.update({
        where: { id: selected(28).id },
        data: { planId: null, classClosurePending: true },
      });
      await roundTrip({ ...move, selection: [selected(28)], planId: roomIds[5]! });
      await roundTrip({ ...move, selection: [selected(31)], planId: roomIds[5]! });
      await db.semesterPlacement.update({
        where: { id: selected(29).id },
        data: { stageId: null, planId: null },
      });
      await roundTrip({ ...scope, selection: [selected(29)], action: "stage", stageId: nextId });
      const left = await api.decide({
        ...scope,
        selection: [selected(32)],
        action: "exit",
        reasonCode: "SCHEDULE_CONFLICT",
        reason: "Horário",
        lastDay: "2097-06-30",
        pending: "Devolver o livro",
        signed: false,
      });
      await roundTrip({ ...scope, selection: left, action: "undoExit" });
      const moved = await api.decide({ ...move, selection: [selected(33)], planId: roomIds[5]! });
      await roundTrip({ ...scope, selection: moved, action: "undoMove" });
    },
  );
  const config = {
    ...scope,
    previousMinimum: 4,
    version: 0,
    minimum: 6,
    criteria: { ...board.settings.criteria, grade: "warn" as const },
  };
  await api.configure(config);
  await assert.rejects(api.configure(config), { code: "CONFLICT" });

  await context.test("track changes and legacy stages", async () => {
    await db.track.create({ data: { id: otherTrackId, productLineId, name: key + "2" } });
    const destination = await db.stage.create({
      data: { trackId: otherTrackId, name: "C", internalCode: "C", sequence: 1 },
    });
    const confirmed = await api.decide({ ...confirm, selection: [selected(30)] });
    await roundTrip({
      ...scope,
      action: "changeTrack",
      selection: confirmed,
      stageId: destination.id,
    });
    const selection = [selected(21)];
    const change = { ...scope, action: "changeTrack" as const, selection };
    await assert.rejects(api.decide({ ...change, stageId: nextId }), { code: "BAD_REQUEST" });
    await api.decide({ ...change, stageId: destination.id });
    const detail = await api.person({ ...scope, id: selected(21).id });
    assert.equal(detail.person.lastStage, false);
    const [latest] = await organization.caseHistory({ id: selected(21).id });
    assert.equal(latest?.proposal?.changeTrack, true);
    assert.equal(latest.recordedBy?.name, actor.name);
    assert.equal(latest.proposal.placed, detail.person.roomId !== null);
    await db.stage.updateMany({ where: { trackId }, data: { status: "LEGACY" } });
    const retired = await api.board(scope);
    assert.equal(
      retired.people.find((candidate) => candidate.id === selected(699).id)?.lastStage,
      true,
    );
    const intermediate = retired.people.find((candidate) => candidate.id === selected(21).id)!;
    assert.equal(intermediate.lastStage, false);
    assert.ok(!intermediate.gaps.includes("Percurso não informado"));
  });
});
