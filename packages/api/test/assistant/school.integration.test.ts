import { instructions } from "../../src/assistant/prompt.js";
import { resolveAppointmentMeeting } from "../../src/appointments/scheduling.js";
import { readPendingLessons } from "../../src/dashboard/home-lessons.js";
import { lessons } from "../../src/assistant/sources/lessons.js";
import { schedules } from "../../src/assistant/sources/schedules.js";
import { limit, type Source } from "../../src/assistant/sources/contract.js";
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { db, type Prisma } from "@lazuli/db";
import {
  createConversation,
  forgetConversation,
  type Session,
  openConversation,
  SourceError,
  type Conversation,
} from "../../src/assistant/index.js";
import { listClassRoster } from "../../src/classes/read.js";
import {
  ADMIN,
  CLASS_A_CODE,
  CLASS_B_CODE,
  caller,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
  TEACHER_A_NAME,
} from "../support/students-list-test-support.js";

before(async () => {
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
});
after(cleanStudentsListFixture);

const active: { session: Session; id: string }[] = [];
afterEach(async () => {
  for (const { session, id } of active.splice(0)) await forgetConversation(session, id);
});
async function adminChat(now: Date): Promise<Conversation> {
  const session = { db, staffUser: ADMIN, now };
  const id = await createConversation(session);
  active.push({ session, id });
  return openConversation(session, id, { signal: new AbortController().signal });
}
async function schoolChat(nome: string, operations: boolean): Promise<Conversation> {
  const options = { signal: new AbortController().signal };
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  await assert.rejects(createConversation({ db, staffUser: teacher, now: NOW }), SourceError);
  const where = { id: ADMIN.id };
  try {
    await db.user.update({ where, data: { role: "SECRETARY" } });
    const limited = { db, staffUser: { ...ADMIN, role: "SECRETARY" as const }, now: NOW };
    const id = await createConversation(limited);
    const restricted = await openConversation(limited, id, options);
    const catalog = await restricted.catalog();
    const source = catalog.find((item) => item.key === nome);
    assert.equal(Boolean(source), operations);
    if (source) {
      assert.ok(source.columns.every((column) => column.name !== "professor"));
      await assert.rejects(
        restricted.read({ nome, filtros: { professor: "PROFESSOR_001" } }),
        SourceError,
      );
    } else await assert.rejects(restricted.read({ nome }), SourceError);
    await forgetConversation(limited, id);
  } finally {
    await db.user.update({ where, data: { role: "ADMIN" } });
  }
  return adminChat(NOW);
}

void it("matches the roster for the entry period and limits access to structured fields", async () => {
  const nome = "lista_matriculas";
  const chat = await schoolChat(nome, true);
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
  const input = { database: db, id: group.id, now: NOW, search: "", page: 1, pageSize: 10 };
  const roster = await listClassRoster({ ...input, situations: [] });
  const current = await listClassRoster({ ...input, situations: ["CURRENT"] });
  const student = roster.rows[0]?.student;
  assert.ok(student);
  const aluno = await chat.mask(student.fullName);
  assert.match(aluno, /^ALUNO_\d+$/u);
  const period = { de: "2044-02-01", ate: "2044-02-01" };
  const one = await chat.read({ nome, filtros: { ...period, aluno } });
  assert.equal(one.result.total, 1);
  const turma = one.result.rows[0]?.turma;
  assert.ok(turma);
  assert.match(String(turma), /^TURMA_\d+$/u);
  const { result } = await chat.read({ nome, filtros: { ...period, turma } });
  assert.equal(result.total, roster.total);
  assert.equal(result.rows.filter((row) => row.ocupa_vaga).length, current.total);
  assert.ok(result.rows.every((row) => !Object.hasOwn(row, "observacoes")));
  await assert.rejects(chat.read({ nome, filtros: { observacoes: "x" } }), SourceError);
  await assert.rejects(chat.read({ nome, filtros: { ocupa_vaga: "sim" } }), SourceError);
  const empty = await chat.read({ nome, filtros: { ate: "2044-01-31", aluno } });
  assert.equal(empty.result.total, 0);
});

void it("matches confirmed marks on the weekly dashboard through today", async () => {
  const nome = "lista_presencas";
  const chat = await schoolChat(nome, true);
  const weeks = await caller().dashboard.weeklyAttendance({ year: 2044 });
  const period = { de: "2044-01-01", ate: "2044-12-31" };
  const { result } = await chat.read({ nome, filtros: period });
  assert.equal(
    result.total,
    weeks.reduce((total, week) => total + week.marked, 0),
  );
  assert.equal(
    result.rows.filter((row) => row.presente).length,
    weeks.reduce((total, week) => total + week.present, 0),
  );
  const aluno = result.rows[0]?.aluno;
  assert.ok(aluno);
  assert.match(String(aluno), /^ALUNO_\d+$/u);
  const filtered = await chat.read({ nome, filtros: { ...period, aluno } });
  assert.deepEqual(
    filtered.result.rows,
    result.rows.filter((row) => row.aluno === aluno),
  );
  await assert.rejects(chat.read({ nome, filtros: { presente: "sim" } }), SourceError);
  const empty = await chat.read({ nome, filtros: { de: "2044-04-16" } });
  assert.equal(empty.result.total, 0);
});

void it("matches non-cancelled sessions and distinguishes a confirmed roll from a lesson record", async () => {
  const nome = "lista_aulas";
  const chat = await schoolChat(nome, true);
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_A_CODE } });
  const page = await caller().classes.sessions({ id: group.id });
  const period = { de: "2044-03-01", ate: "2044-03-31" };
  const professor = await chat.mask(TEACHER_A_NAME);
  const { result } = await chat.read({ nome, filtros: { ...period, professor } });
  assert.equal(result.total, page.rows.filter((row) => row.status === "SCHEDULED").length);
  assert.ok(result.total > 0);
  assert.ok(
    result.rows.every(
      (row) =>
        row.professor === professor &&
        row.titular === professor &&
        row.chamada_confirmada &&
        !row.registro_com_chamada,
    ),
  );
  await assert.rejects(chat.read({ nome, filtros: { situacao_chamada: "inválida" } }), SourceError);
  await assert.rejects(
    chat.read({ nome, filtros: { ...period, substituto: professor } }),
    /aparece em professor/u,
  );
  const outside = await chat.read({ nome, filtros: { de: "2044-04-01", substituto: professor } });
  assert.equal(outside.result.total, 0);
  const recorded = await chat.read({
    nome,
    filtros: { ...period, professor, registro_com_chamada: true },
  });
  assert.equal(recorded.result.total, 0);
});

void it("matches the weekly slots in the class list for a teacher", async () => {
  const nome = "lista_horarios";
  const chat = await schoolChat(nome, true);
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  const page = await caller().classes.list({ teacherIds: [teacher.id] });
  const professor = await chat.mask(teacher.name);
  const { result } = await chat.read({ nome, filtros: { professor } });
  assert.equal(
    result.total,
    page.rows.reduce((total, row) => total + row.scheduleSlots.length, 0),
  );
  assert.ok(result.total > 0);
  assert.ok(result.rows.every((row) => row.professor === professor && row.dia === row.dia_semana));
  await assert.rejects(chat.read({ nome, filtros: { dia: "inválido" } }), SourceError);
  const sunday = await chat.read({ nome, filtros: { professor, dia: "domingo" } });
  assert.equal(sunday.result.total, 0);
});

void it("matches the teacher directory and sums regular weekly slots", async () => {
  const nome = "lista_professores";
  const chat = await schoolChat(nome, false);
  const page = await caller().teachers.directory({});
  const directory = await chat.read({ nome });
  assert.equal(directory.result.total, page.total);
  assert.ok(directory.result.rows.every((row) => row.data === "2044-04-15"));
  const professor = await chat.mask(TEACHER_A_NAME);
  const { result } = await chat.read({ nome, filtros: { professor } });
  assert.equal(result.total, 1);
  assert.equal(result.rows[0]?.turmas, 1);
  assert.equal(result.rows[0]?.horas_semanais, 3);
  await assert.rejects(chat.read({ nome, filtros: { turmas: "uma" } }), SourceError);
  const past = await chat.read({ nome, filtros: { professor, ate: "1900-01-01" } });
  assert.equal(past.result.total, 0);
});

void it("keeps recent missing rolls separate from dashboard pending rolls", async () => {
  const now = new Date("2044-03-11T12:00:00Z");
  const where = { class: { internalCode: CLASS_A_CODE } };
  await db.classSession.updateMany({
    where,
    data: { attendanceConfirmedAt: null, attendanceConfirmedById: null },
  });
  try {
    const chat = await adminChat(now);
    const dashboard = await readPendingLessons(db, now);
    const pending = dashboard
      .flatMap((group) => group.lessons)
      .filter((row) => row.missing.includes("chamada") && row.date.startsWith("2044-03"));
    const { result } = await chat.read({
      nome: "lista_aulas",
      filtros: { de: "2044-03-01", ate: "2044-03-31", chamada_pendente: true },
    });
    assert.equal(pending.length, 1);
    assert.equal(result.total, pending.length);
    assert.equal(result.rows[0]?.data, pending[0]?.date);
  } finally {
    const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
    await db.classSession.updateMany({
      where,
      data: { attendanceConfirmedAt: NOW, attendanceConfirmedById: teacher.id },
    });
  }
});
void it("distinguishes an ongoing lesson from the next start in model guidance", () => {
  assert.match(lessons.meaning, /Aulas dadas = chamada_confirmada=true/u);
  assert.match(lessons.meaning, /em andamento/u);
  assert.match(lessons.meaning, /próxima a começar/iu);
  assert.equal(lessons.example, "chamada_pendente=true");
});

type ObservedRead = Prisma.ClassScheduleSlotFindManyArgs | Prisma.ClassSubstitutionFindManyArgs;
async function inspectRead(
  source: Source,
  model: "classScheduleSlot" | "classSubstitution",
): Promise<ObservedRead[]> {
  const calls: ObservedRead[] = [];
  await db.$transaction(async (tx) => {
    const observed = new Proxy(tx, {
      get(target, key) {
        if (key !== model) return Reflect.get(target, key as keyof typeof target);
        return {
          findMany(input: ObservedRead) {
            calls.push(input);
            return Promise.resolve([]);
          },
        };
      },
    });
    await source.query({
      tx: observed,
      columns: new Set(Object.keys(source.columns)),
      actor: ADMIN,
      now: NOW,
      from: "2044-02-01",
      to: "2044-03-02",
      stageCodes: new Set(),
      references: {
        stages: new Map(),
        token: () => "REF_001",
        personIds: () => [],
        personRef: () => null,
        document: () => null,
        matchesName: () => false,
      },
    });
  });
  return calls;
}
void it("bounds weekly slots in the database by the class start period", async () => {
  const calls = await inspectRead(schedules, "classScheduleSlot");
  assert.equal(calls.length, 1);
  assert.match(JSON.stringify(calls), /startDate/u);
  assert.equal(calls[0]?.take, limit + 1);
});
void it("reads substitutions only for selected sessions and dates", async () => {
  const calls = await inspectRead(lessons, "classSubstitution");
  const selected = await db.classSession.findFirstOrThrow({
    where: { class: { internalCode: CLASS_A_CODE }, date: new Date("2044-03-02") },
  });
  assert.equal(calls.length, 1);
  assert.ok(JSON.stringify(calls).includes(selected.id));
  assert.match(JSON.stringify(calls), /2044-03-02/u);
  assert.doesNotMatch(JSON.stringify(calls), /2044-03-23/u);
});

async function enrolledStudent(): Promise<{ id: string; fullName: string }> {
  const enrollment = await db.enrollment.findFirstOrThrow({
    where: { class: { internalCode: CLASS_A_CODE } },
    select: { student: { select: { id: true, fullName: true } } },
  });
  return enrollment.student;
}

void it("matches the occurrence log by student and event date without disclosing accounts", async () => {
  const nome = "lista_ocorrencias";
  const chat = await schoolChat(nome, true);
  const student = await enrolledStudent();
  const aluno = await chat.mask(student.fullName);
  const event = await db.pedagogicalOccurrence.create({
    data: {
      studentId: student.id,
      recordedById: ADMIN.id,
      category: "HOMEWORK",
      title: "private",
      account: "private",
      occurredOn: new Date("2044-03-03"),
      occurredTime: "09:30",
    },
  });
  try {
    const date = "2044-03-03";
    const page = await caller().occurrences.list({ studentId: student.id, from: date, to: date });
    const { result } = await chat.read({ nome, filtros: { aluno, de: date, ate: date } });
    assert.equal(result.total, page.total);
    assert.equal(result.rows[0]?.hora, "09:30");
    assert.doesNotMatch(JSON.stringify(result), /private/u);
    await assert.rejects(chat.read({ nome, filtros: { categoria: "inválida" } }), SourceError);
    const empty = await chat.read({ nome, filtros: { aluno, de: "2044-03-04" } });
    assert.equal(empty.result.total, 0);
  } finally {
    await db.pedagogicalOccurrence.delete({ where: { id: event.id } });
  }
});

async function createIntervention(studentId: string): Promise<{ id: string }> {
  return db.pedagogicalIntervention.create({
    data: {
      studentId,
      recordedById: ADMIN.id,
      responsibleId: ADMIN.id,
      title: "private",
      treatment: "private",
      performedOn: new Date("2044-03-03"),
    },
    select: { id: true },
  });
}
void it("matches interventions for the student and protects the responsible person's identity", async () => {
  const nome = "lista_intervencoes";
  const chat = await schoolChat(nome, true);
  const student = await enrolledStudent();
  const where = await createIntervention(student.id);
  try {
    const aluno = await chat.mask(student.fullName);
    const author = await db.user.findUniqueOrThrow({ where: { id: ADMIN.id } });
    const colaborador = await chat.mask(author.name);
    assert.match(colaborador, /^COLABORADOR_\d+$/u);
    const page = await caller().interventions.list({ studentId: student.id });
    const { result } = await chat.read({ nome, filtros: { aluno, colaborador } });
    assert.equal(result.total, page.total);
    assert.equal(result.rows[0]?.colaborador, colaborador);
    await assert.rejects(
      chat.read({ nome, filtros: { colaborador: aluno } }),
      /papel de colaborador.*filtro aluno/u,
    );
    assert.doesNotMatch(JSON.stringify(result), /private/u);
    await assert.rejects(chat.read({ nome, filtros: { de: "2044-02-31" } }), SourceError);
    const empty = await chat.read({ nome, filtros: { aluno, de: "2044-03-04" } });
    assert.equal(empty.result.total, 0);
  } finally {
    await db.pedagogicalIntervention.delete({ where });
  }
});

void it("matches follow-ups in the intervention detail on the São Paulo registration day", async () => {
  const nome = "lista_acompanhamentos";
  const chat = await schoolChat(nome, true);
  const student = await enrolledStudent();
  const where = await createIntervention(student.id);
  const interventionId = where.id;
  try {
    await db.pedagogicalFollowUp.create({
      data: {
        interventionId,
        recordedById: ADMIN.id,
        body: "private",
        createdAt: new Date("2044-03-05T01:30:00Z"),
      },
    });
    const aluno = await chat.mask(student.fullName);
    const detail = await caller().interventions.byId(where);
    const { result } = await chat.read({
      nome,
      filtros: { aluno, de: "2044-03-04", ate: "2044-03-04" },
    });
    assert.equal(result.total, detail.followUps.length);
    await assert.rejects(
      chat.read({ nome, filtros: { colaborador: aluno } }),
      /papel de colaborador.*filtro aluno/u,
    );
    assert.match(String(result.rows[0]?.colaborador), /^COLABORADOR_\d+$/u);
    assert.doesNotMatch(JSON.stringify(result), /private/u);
    await assert.rejects(chat.read({ nome, filtros: { de: "2044-02-31" } }), SourceError);
    const empty = await chat.read({ nome, filtros: { aluno, de: "2044-03-05" } });
    assert.equal(empty.result.total, 0);
  } finally {
    await db.pedagogicalFollowUp.deleteMany({ where: { interventionId } });
    await db.pedagogicalIntervention.delete({ where });
  }
});

void it("matches the destination picker and excludes a student's own lesson", async () => {
  const nome = "lista_destinos";
  await schoolChat(nome, true);
  const now = new Date("2044-03-01T12:00:00Z");
  const chat = await adminChat(now);
  const date = "2044-03-02";
  const period = { de: date, ate: date };
  const options = await caller(now).appointments.destinations({ date });
  const { result } = await chat.read({ nome, filtros: period });
  assert.equal(result.total, options.length);
  assert.ok(result.total > 0);
  assert.equal(result.rows[0]?.turmas_em_conflito, result.rows[0]?.turma);
  const student = await enrolledStudent();
  const aluno = await chat.mask(student.fullName);
  const empty = await chat.read({ nome, filtros: { ...period, aluno } });
  assert.equal(empty.result.total, 0);
  await assert.rejects(chat.read({ nome, filtros: { de: date } }), SourceError);
});

void it("leaves weekly slots unassigned after departure without a successor", async () => {
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  const nome = "lista_horarios";
  const chat = await schoolChat(nome, true);
  const professor = await chat.mask(teacher.name);
  const beforeDeparture = await chat.read({ nome, filtros: { professor } });
  const turma = beforeDeparture.result.rows[0]?.turma;
  assert.ok(turma);
  const where = { userId: teacher.id };
  const previous = await db.teacherProfile.findUnique({ where });
  const departureDate = new Date("2044-04-14");
  await db.teacherProfile.upsert({
    where,
    create: { ...where, departureDate },
    update: { departureDate },
  });
  try {
    const { result } = await chat.read({ nome, filtros: { turma } });
    assert.equal(result.total, beforeDeparture.result.total);
    assert.ok(result.rows.every((row) => row.professor === null));
  } finally {
    await (previous
      ? db.teacherProfile.update({ where, data: { departureDate: previous.departureDate } })
      : db.teacherProfile.delete({ where }));
  }
});

void it("uses the event month for both month and period filters despite later registration", async () => {
  const nome = "lista_ocorrencias";
  const student = await enrolledStudent();
  const common = {
    studentId: student.id,
    recordedById: ADMIN.id,
    category: "HOMEWORK" as const,
    title: "private",
    account: "private",
    createdAt: new Date("2044-03-14T12:00:00Z"),
  };
  const events = await db.pedagogicalOccurrence.createManyAndReturn({
    data: [
      { ...common, occurredOn: new Date("2044-02-28"), occurredTime: "11:00" },
      { ...common, occurredOn: new Date("2044-03-10"), occurredTime: "11:00" },
    ],
  });
  try {
    const chat = await schoolChat(nome, true);
    const aluno = await chat.mask(student.fullName);
    const all = await chat.read({ nome, filtros: { aluno } });
    const earlier = all.result.rows.find((row) => row.data === "2044-02-28");
    assert.equal(earlier?.cadastro, "2044-03-14");
    assert.equal(earlier?.mes, "2044-02");
    const period = await chat.read({
      nome,
      filtros: { aluno, de: "2044-03-01", ate: "2044-03-31" },
    });
    const month = await chat.read({ nome, filtros: { aluno, mes: "2044-03" } });
    assert.equal(period.result.total, 1);
    assert.deepEqual(month.result.rows, period.result.rows);
  } finally {
    await db.pedagogicalOccurrence.deleteMany({
      where: { id: { in: events.map((row) => row.id) } },
    });
  }
});

async function checkRestrictedStaff(chat: Conversation, nome: string): Promise<void> {
  const catalog = await chat.catalog();
  const source = catalog.find((item) => item.key === nome);
  assert.ok(source);
  assert.ok(source.columns.every((column) => column.name !== "colaborador"));
  const colaborador = await chat.mask(TEACHER_A_NAME);
  assert.match(colaborador, /^PESSOA_NAO_LOCALIZADA_\d+$/u);
  await assert.rejects(chat.read({ nome, filtros: { colaborador } }), SourceError);
  const { id, result } = await chat.read({ nome });
  assert.ok(result.total > 0);
  assert.ok(result.rows.every((row) => !Object.hasOwn(row, "colaborador")));
  const saved = await chat.result(id);
  assert.ok(saved.columns.every((column) => column.name !== "colaborador"));
}
void it("keeps restricted staff fields out of descriptions, examples and schemas", async () => {
  try {
    for (const role of ["SECRETARY", "COORDINATOR", "ADMIN", "SYSTEM_ADMIN"] as const) {
      await db.user.update({ where: { id: ADMIN.id }, data: { role } });
      const session = { db, staffUser: { ...ADMIN, role }, now: NOW };
      const id = await createConversation(session);
      const chat = await openConversation(session, id, { signal: new AbortController().signal });
      const catalog = await chat.catalog();
      const prompt = instructions({ role, now: NOW, semester: "2044.1" }, catalog);
      const restricted = role === "SECRETARY" || role === "COORDINATOR";
      const staff = /professor|titular|substituto|colaborador/iu;
      if (restricted) assert.doesNotMatch(prompt, staff);
      else assert.match(prompt, /titular é o habitual/u);
      for (const item of catalog) {
        await assert.rejects(chat.read({ nome: item.key, esquema: true }), (error: Error) => {
          assert.ok(error instanceof SourceError);
          assert.match(error.message, /Use de e ate/u);
          if (restricted) assert.doesNotMatch(error.message, staff);
          else if (item.key === "lista_aulas") assert.match(error.message, /titular/u);
          return true;
        });
      }
      await forgetConversation(session, id);
    }
  } finally {
    await db.user.update({ where: { id: ADMIN.id }, data: { role: "ADMIN" } });
  }
});
void it("masks staff names without granting intervention aliases to operations profiles", async () => {
  const student = await enrolledStudent();
  const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
  const where = await createIntervention(student.id);
  const interventionId = where.id;
  try {
    await db.pedagogicalIntervention.update({ where, data: { responsibleId: teacher.id } });
    await db.pedagogicalFollowUp.create({
      data: { interventionId, recordedById: teacher.id, body: "private" },
    });
    const admin = await adminChat(NOW);
    const professor = await admin.mask(teacher.name);
    assert.match(professor, /^PROFESSOR_\d+$/u);
    for (const nome of ["lista_intervencoes", "lista_acompanhamentos"]) {
      const { result } = await admin.read({ nome, filtros: { colaborador: professor } });
      assert.equal(result.total, 1);
      assert.equal(result.rows[0]?.colaborador, professor);
    }
    for (const role of ["SECRETARY", "COORDINATOR"] as const) {
      await db.user.update({ where: { id: ADMIN.id }, data: { role } });
      const session = { db, staffUser: { ...ADMIN, role }, now: NOW };
      const id = await createConversation(session);
      const chat = await openConversation(session, id, { signal: new AbortController().signal });
      await checkRestrictedStaff(chat, "lista_intervencoes");
      await checkRestrictedStaff(chat, "lista_acompanhamentos");
      await forgetConversation(session, id);
    }
  } finally {
    await db.user.update({ where: { id: ADMIN.id }, data: { role: "ADMIN" } });
    await db.pedagogicalFollowUp.deleteMany({ where: { interventionId } });
    await db.pedagogicalIntervention.delete({ where });
  }
});

void it("matches scheduling for projected classes, trials and free destinations", async () => {
  const now = new Date("2044-03-01T12:00:00Z");
  const student = await enrolledStudent();
  const group = await db.class.findFirstOrThrow({ where: { internalCode: CLASS_B_CODE } });
  const times = {
    startTime: new Date("1970-01-01T19:00:00Z"),
    endTime: new Date("1970-01-01T20:00:00Z"),
  };
  const dates = ["2044-04-04", "2044-04-05", "2044-04-07"];
  const candidate = await db.admissionCandidate.create({
    data: {
      studentId: student.id,
      fullName: student.fullName,
      email: "trial@example.com",
      recordedById: ADMIN.id,
    },
  });
  try {
    const teacher = await db.user.findFirstOrThrow({ where: { name: TEACHER_A_NAME } });
    await db.entryVisit.create({
      data: {
        candidateId: candidate.id,
        kind: "INTRODUCTION",
        teacherId: teacher.id,
        recordedById: ADMIN.id,
        format: "IN_PERSON",
        date: new Date("2044-04-05"),
        ...times,
      },
    });
    const slots = await db.classSession.createManyAndReturn({
      data: dates.map((date) => ({ classId: group.id, date: new Date(date), ...times })),
    });
    const chat = await adminChat(now);
    const nome = "lista_destinos";
    const period = { de: "2044-04-04", ate: "2044-04-07" };
    const all = await chat.read({ nome, filtros: period });
    assert.equal(all.result.total, dates.length);
    const monday = all.result.rows.find((row) => row.data === "2044-04-04");
    assert.equal(String(monday?.turmas_em_conflito).split(",").length, 2);
    const masked = await chat.mask(student.fullName);
    assert.match(masked, /^\[Mesma pessoa nos papéis ALUNO_\d+, INTERESSADO_\d+\]$/u);
    const aluno = masked.match(/ALUNO_\d+/u)?.[0];
    assert.ok(aluno);
    const { result } = await chat.read({ nome, filtros: { ...period, aluno } });
    assert.deepEqual(
      result.rows.map((row) => row.data),
      ["2044-04-07"],
    );
    for (const slot of slots) {
      const date = slot.date.toISOString().split("T")[0];
      const check = resolveAppointmentMeeting(
        { database: db, staffUser: ADMIN, now },
        {
          id: slot.id,
          studentId: student.id,
          enrollmentId: null,
          purpose: "REINFORCEMENT",
          meeting: { kind: "CLASS", sessionId: slot.id },
          plannedContent: "",
          notes: "",
          coverages: [],
        },
      );
      if (result.rows.some((row) => row.data === date)) {
        const resolved = await check;
        assert.equal(resolved.targetClassSessionId, slot.id);
      } else {
        await assert.rejects(check, date === "2044-04-04" ? /já tem aula/u : /experimental/u);
      }
    }
  } finally {
    await db.classSession.deleteMany({
      where: { classId: group.id, date: { in: dates.map((date) => new Date(date)) } },
    });
    await db.entryVisit.deleteMany({ where: { candidateId: candidate.id } });
    await db.admissionCandidate.delete({ where: { id: candidate.id } });
  }
});

void it("counts future seats at the class start and accepts the exact local stage title", async () => {
  const chat = await adminChat(new Date("2044-01-15T12:00:00Z"));
  const turma = await chat.mask(CLASS_A_CODE);
  const group = await db.class.findFirstOrThrow({
    where: { internalCode: CLASS_A_CODE },
    include: { sharedStage: true },
  });
  const count = await db.enrollment.count({
    where: {
      classId: group.id,
      deletedAt: null,
      entryDate: { lte: new Date("2044-02-01") },
      exitDate: null,
    },
  });
  assert.ok(count > 0);
  const estagio = group.sharedStage!.name;
  const { result } = await chat.read({ nome: "lista_turmas", filtros: { turma, estagio } });
  assert.equal(result.rows[0]?.alunos, count);
  assert.equal(result.rows[0]?.vagas, Math.max(0, group.capacity - count));
  assert.ok(!JSON.stringify(result).includes(estagio));
});
