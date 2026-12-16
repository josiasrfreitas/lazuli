import { lista, data, hora, idade, iso, type Context } from "./base.js";
import { now, today } from "../chat/fixture.js";
import { Feedback } from "../chat/gate.js";
import { currentEnrollmentWhere, listClasses } from "../../packages/api/src/classes/read.js";
import { buildStudentListWhere } from "../../packages/api/src/students/list-query.js";
import { teacherDirectory } from "../../packages/api/src/teachers/directory.js";
import { saoPauloDateOnly } from "../../packages/domain/src/session-time.js";
import { rematricula, classAtDate } from "../../packages/api/src/agent-data/index.js";
import { sql } from "../../packages/api/node_modules/kysely/dist/esm/index.js";
const current = currentEnrollmentWhere(new Date(today));
const days = {
  MONDAY: "segunda",
  TUESDAY: "terça",
  WEDNESDAY: "quarta",
  THURSDAY: "quinta",
  FRIDAY: "sexta",
  SATURDAY: "sábado",
  SUNDAY: "domingo",
};
async function classes({ tx, id, g }: Context, slots: boolean) {
  const page = await listClasses({
    database: tx,
    now,
    values: {
      page: 1,
      pageSize: 5001,
      search: "",
      scheduleTypes: [],
      formats: [],
      teacherIds: [],
      stageIds: [],
      semesterIds: [],
      statuses: [],
    },
  });
  if (page.total > 5000) throw new Feedback("Mais de 5000 turmas.");
  return page.rows.flatMap((c) => {
    const inicio = c.startDate ?? g.periods.find((p) => p.id === c.semesterId)?.startDate;
    const base = {
      ...(inicio ? data(inicio) : { data: null, mes: null, dia_semana: null }),
      turma: id(c.id),
      semestre: c.semester.name,
      professor: id(c.currentTeacher?.id),
      estagio: c.sharedStage?.internalCode ?? null,
      nivel: c.sharedStage?.name ?? null,
      trilha: c.sharedStage?.track.name ?? null,
      situacao: c.status,
      capacidade: c.capacity,
      alunos: c.occupancy,
      vagas: Math.max(0, c.capacity - c.occupancy),
      tipo: c.scheduleType,
      formato: c.format,
    };
    return slots
      ? c.scheduleSlots.map((s) => ({
          ...base,
          dia: days[s.weekday],
          dia_semana: days[s.weekday],
          ...hora(s.startTime),
          fim: hora(s.endTime).hora,
        }))
      : [base];
  });
}
export const escola = {
  lista_matriculas: lista(
    "classes.roster",
    "Matrícula por entrada em turma, com saída, motivo e ocupação atual.",
    async ({ tx, id, range }) => {
      const where = { deletedAt: null, entryDate: range, class: { deletedAt: null } };
      const rows = await tx.enrollment.findMany({
        where,
        select: {
          id: true,
          entryDate: true,
          exitDate: true,
          exitReason: true,
          studentId: true,
          classId: true,
          class: { select: { semester: { select: { name: true } } } },
        },
      });
      const ativas = new Set(
        (
          await tx.enrollment.findMany({ where: { AND: [current, where] }, select: { id: true } })
        ).map((e) => e.id),
      );
      return rows.map((r) => ({
        ...data(r.entryDate),
        entrada: iso(r.entryDate),
        saida: r.exitDate ? iso(r.exitDate) : null,
        motivo: r.exitReason,
        transferencia: r.exitReason === "TRANSFERRED",
        matricula: id(r.id),
        aluno: id(r.studentId),
        turma: id(r.classId),
        semestre: r.class.semester.name,
        ocupa_vaga: ativas.has(r.id),
      }));
    },
  ),
  lista_alunos: lista(
    "students.list students.byId",
    "Aluno por cadastro, idade hoje, responsável e matrícula atual mais recente.",
    async ({ tx, id, de, ate }) => {
      const rows = await tx.student.findMany({
        where: buildStudentListWhere(
          { status: "all", registeredFrom: de, registeredTo: ate, now },
          {},
        ),
        select: {
          id: true,
          birthDate: true,
          guardianId: true,
          createdAt: true,
          status: true,
          enrollments: {
            where: current,
            orderBy: { entryDate: "desc" },
            take: 1,
            select: {
              id: true,
              classId: true,
              entryDate: true,
              class: { select: { sharedStage: { select: { name: true } } } },
              progressRecords: {
                where: {
                  deletedAt: null,
                  startDate: { lte: new Date(today) },
                  OR: [{ endDate: null }, { endDate: { gte: new Date(today) } }],
                },
                orderBy: { startDate: "desc" },
                take: 1,
                select: { stage: { select: { name: true } } },
              },
            },
          },
        },
      });
      return rows.map((r) => {
        const e = r.enrollments[0];
        return {
          ...data(saoPauloDateOnly(r.createdAt)),
          aluno: id(r.id),
          idade: idade(r.birthDate),
          responsavel: id(r.guardianId),
          situacao: r.status,
          matricula: id(e?.id),
          turma: id(e?.classId),
          entrada: e ? iso(e.entryDate) : null,
          estagio: e?.progressRecords[0]?.stage.name ?? e?.class.sharedStage?.name ?? null,
        };
      });
    },
  ),
  lista_turmas: lista(
    "classes.list",
    "Turma de qualquer semestre por início da turma ou do semestre, ocupação hoje.",
    (c) => classes(c, false),
  ),
  lista_horarios: lista(
    "classes.list",
    "Horário semanal por início da turma ou semestre, dia da grade e turno.",
    (c) => classes(c, true),
  ),
  lista_professores: lista(
    "teachers.directory",
    "Professor atual por cadastro, carga semanal da grade atual, sem exceções.",
    async ({ tx, id }) => {
      const page = await teacherDirectory({
        database: tx,
        input: { search: "", page: 1, pageSize: 5001 },
        now,
      });
      if (page.total > 5000) throw new Feedback("Mais de 5000 professores.");
      const users = await tx.user.findMany({
        where: { id: { in: page.rows.map((t) => t.id) } },
        select: { id: true, createdAt: true },
      });
      const dates = new Map(users.map((u) => [u.id, saoPauloDateOnly(u.createdAt)]));
      return page.rows.map((t) => ({
        ...data(dates.get(t.id)!),
        professor: id(t.id),
        turmas: t.classes.length,
        horas_semanais:
          t.classes
            .flatMap((c) => c.scheduleSlots)
            .reduce((sum, s) => sum + (+s.endTime - +s.startTime), 0) / 3600000,
      }));
    },
  ),
  lista_rematriculas: lista(
    "dashboard.reenrollment semesterOrganization.students",
    "Aluno elegível por campanha, pelo início do semestre alvo. Situação oficial de hoje.",
    async ({ tx, id }) => {
      const source = rematricula.source({
        today,
        db: tx.$kysely,
        request: { filters: [], groupBy: [] },
      });
      const school = classAtDate(sql<Date>`event.origin_end`, "campaign");
      const result = await sql<{
        dia: string;
        student_id: string;
        turma: string;
        semestre_alvo: string;
        situacao_rematricula: string;
        estagio_destino: string;
        confirmed: string | null;
      }>`select event.day::text dia,event.student_id,school.turma,event.semestre_alvo,event.situacao_rematricula,event.estagio_destino,event.renewed_on::text confirmed from ${source} join "Student" student on student.id=event.student_id cross join lateral (${school}) school`.execute(
        tx.$kysely,
      );
      return result.rows.map((r) => ({
        ...data(r.dia),
        aluno: id(r.student_id),
        turma: id(r.turma),
        semestre: r.semestre_alvo,
        situacao: r.situacao_rematricula,
        estagio_destino: r.estagio_destino,
        confirmacao: r.confirmed,
      }));
    },
  ),
};
