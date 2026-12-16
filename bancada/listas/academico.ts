import { sessionEndInstant } from "../../packages/domain/src/session-time.js";
import { teachingMinutes } from "../../packages/domain/src/teacher-schedule.js";
import { listAppointments } from "../../packages/api/src/appointments/read.js";
import {
  recordSessionInclude,
  responsibleTeacher,
} from "../../packages/api/src/class-records/data.js";
import { Feedback } from "../chat/gate.js";
import { lista, data, hora } from "./base.js";
import { today, now } from "../chat/fixture.js";
import { usualTeacherOn } from "../../packages/api/src/teachers/responsibility.js";
import { listAbsences } from "../../packages/api/src/appointments/absences.js";
const stage = { select: { name: true, track: { select: { name: true } } } };
const turma = {
  select: {
    ...recordSessionInclude.class.select,
    sharedStage: stage,
    semester: { select: { name: true } },
  },
};
const scheduled = { deletedAt: null, status: "SCHEDULED", class: { deletedAt: null } } as const;
export const academico = {
  lista_agendamentos: lista(
    "appointments.list",
    "Atendimento por data agendada, tipo, professor, minutos previstos e realizados. Aula destino pode coincidir com carga da turma.",
    async ({ tx, g, id, de, ate }) => {
      const rows = await listAppointments(
        { database: tx, staffUser: g.staffUser, now },
        { from: de ?? "0001-01-01", through: ate ?? "9999-12-31" },
      );
      return rows.map((r) => ({
        ...data(r.date),
        ...hora(r.startTime),
        fim: r.endTime,
        agendamento: id(r.id),
        aluno: id(r.student.id),
        professor: id(r.teacher?.id),
        matricula: id(r.enrollmentId),
        aula: id(r.targetClassSessionId),
        tipo: r.purpose,
        situacao: r.status,
        formato: r.format,
        previstos_min: teachingMinutes(r),
        realizados_min: r.performedMinutes,
        atrasado: r.overdue,
      }));
    },
  ),
  lista_aulas: lista(
    "classes.sessions classRecords.list",
    "Aula não cancelada por data. Base da chamada = TODAS até o corte, faltante se chamada_confirmada=false. Não filtre realizada (exige registro e confirmação).",
    async ({ tx, id, range }) => {
      const rows = await tx.classSession.findMany({
        where: { ...scheduled, date: range },
        include: {
          class: turma,
          scheduleSlot: { select: { startTime: true } },
          classRecord: recordSessionInclude.classRecord,
        },
      });
      return rows.map((a) => {
        const titular = a.responsibilityFrozenAt
          ? a.usualTeacherId
          : usualTeacherOn(a.class, a.date)?.id;
        const substituto = a.class.substitutions.find(
          (s) =>
            +s.date === +a.date &&
            (a.scheduleSlotId ? s.scheduleSlotId === a.scheduleSlotId : s.classSessionId === a.id),
        )?.teacherId;
        const record = a.classRecord?.deletedAt ? null : a.classRecord;
        const hora_grade = a.scheduleSlot ? hora(a.scheduleSlot.startTime).hora : null;
        return {
          ...data(a.date),
          ...hora(a.startTime),
          hora_grade,
          alterada: !!substituto || (hora_grade !== null && hora_grade !== hora(a.startTime).hora),
          fim: hora(a.endTime).hora,
          horas: (+a.endTime - +a.startTime) / 3600000,
          aula: id(a.id),
          turma: id(a.classId),
          semestre: a.class.semester.name,
          estagio: a.class.sharedStage?.name ?? null,
          trilha: a.class.sharedStage?.track.name ?? null,
          professor: id(responsibleTeacher({ ...a, classRecord: record })?.id),
          titular: id(titular),
          substituto: id(substituto),
          realizada: !!record && !!a.attendanceConfirmedAt,
          chamada_confirmada: !!a.attendanceConfirmedAt,
          chamada_pendente: !a.attendanceConfirmedAt && sessionEndInstant(a) <= now,
        };
      });
    },
  ),
  lista_presencas: lista(
    "attendance.sessionRoster classes.sessions",
    "Presença ou falta registrada por aluno e aula confirmada, pela data da aula.",
    async ({ tx, id, range }) => {
      const rows = await tx.attendance.findMany({
        where: {
          deletedAt: null,
          classSession: { ...scheduled, date: range, attendanceConfirmedAt: { not: null } },
          enrollment: { deletedAt: null, student: { deletedAt: null } },
        },
        select: {
          status: true,
          enrollmentId: true,
          enrollment: { select: { studentId: true } },
          classSession: { select: { date: true, startTime: true, classId: true, id: true } },
        },
      });
      return rows.map(({ classSession: a, ...r }) => ({
        ...data(a.date),
        ...hora(a.startTime),
        aluno: id(r.enrollment.studentId),
        matricula: id(r.enrollmentId),
        turma: id(a.classId),
        aula: id(a.id),
        situacao: r.status,
        presente: r.status === "PRESENT",
      }));
    },
  ),
  lista_notas: lista(
    "assessments.student",
    "Nota por aluno, bloco (BLOCK_ONE/BLOCK_TWO/RECOVERY) e competência, pela data da prova.",
    async ({ tx, id, range }) => {
      const where = {
        deletedAt: null,
        startDate: { lte: new Date(today) },
        enrollment: { deletedAt: null, student: { deletedAt: null } },
      };
      const rows = await tx.assessmentGrade.findMany({
        where: {
          deletedAt: null,
          assessedOn: range,
          assessment: { deletedAt: null, progressRecords: { some: where } },
        },
        include: {
          assessment: {
            select: {
              studentId: true,
              stage,
              progressRecords: {
                where,
                orderBy: [{ startDate: "desc" }, { id: "asc" }],
                select: {
                  startDate: true,
                  endDate: true,
                  enrollment: { select: { classId: true } },
                },
              },
            },
          },
        },
      });
      return rows.map(({ assessment: a, ...r }) => ({
        ...data(r.assessedOn),
        aluno: id(a.studentId),
        avaliacao: id(r.assessmentId),
        turma: id(
          a.progressRecords.find(
            (p) => p.startDate <= r.assessedOn && (!p.endDate || p.endDate >= r.assessedOn),
          )?.enrollment.classId,
        ),
        estagio: a.stage.name,
        trilha: a.stage.track.name,
        bloco: r.phase,
        prova: r.competence,
        nota: Number(r.score),
      }));
    },
  ),
  lista_reposicoes: lista(
    "appointments.absences",
    "Falta por data da aula perdida com minutos agendados, realizados e pendentes.",
    async ({ tx, id, de, ate }) => {
      const page = await listAbsences(tx, {
        from: de ?? "0001-01-01",
        through: ate ?? "9999-12-31",
        onlyOpen: false,
        page: 1,
        pageSize: 5001,
      });
      if (page.total > 5000) throw new Feedback("Restrinja o período com de e ate.");
      const links = await tx.attendance.findMany({
        where: { id: { in: page.rows.map((r) => r.id) } },
        select: { id: true, classSessionId: true },
      });
      const aulas = new Map(links.map((a) => [a.id, a.classSessionId]));
      return page.rows.map((r) => ({
        ...data(r.date),
        ...hora(r.startTime),
        aluno: id(r.studentId),
        turma: id(r.classId),
        aula: id(aulas.get(r.id)),
        matricula: id(r.enrollmentId),
        minutos: r.duration,
        agendados: r.reserved,
        realizados: r.compensated,
        pendentes: r.available,
      }));
    },
  ),
};
