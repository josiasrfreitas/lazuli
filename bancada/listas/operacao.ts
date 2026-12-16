import { data, hora, idade, iso, lista } from "./base.js";
import { now } from "../chat/fixture.js";
import { Feedback } from "../chat/gate.js";
import type { Row } from "../chat/contract.js";
import { saoPauloDateOnly } from "../../packages/domain/src/session-time.js";
import { allocationQueue } from "../../packages/api/src/admissions/queue.js";
import { interventionScope, occurrenceScope } from "../../packages/api/src/occurrences/data.js";
import {
  studentMaterialSaleWhere,
  purchasedBooks,
} from "../../packages/db/src/material-purchases.js";
import {
  HOME_GROUPS,
  homeGroupCapability,
  pendingFields,
} from "../../packages/api/src/dashboard/home-model.js";
import { readHomePending } from "../../packages/api/src/dashboard/home-pending.js";
import { holdsCapability } from "../../packages/api/src/trpc/rbac.js";
export const operacao = {
  lista_interessados: lista(
    "admissions.list",
    "Interessado por chegada, etapa e fila de alocação. Turno desejado não cadastrado.",
    async ({ tx, id }) => {
      const queue = await tx.$queryRaw<{ id: string; queue: string }[]>(allocationQueue);
      const filas = new Map(queue.map((r) => [r.id, r.queue]));
      const rows = await tx.admissionCandidate.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          studentId: true,
          enrollmentId: true,
          birthDate: true,
          createdAt: true,
          status: true,
          interest: true,
          source: true,
          scheduleType: true,
          format: true,
          stage: { select: { name: true } },
          allocationPendingAt: true,
        },
      });
      return rows.map((r) => ({
        ...data(saoPauloDateOnly(r.createdAt)),
        interessado: id(r.id),
        aluno: id(r.studentId),
        matricula: id(r.enrollmentId),
        idade: idade(r.birthDate),
        situacao: r.status,
        interesse: r.interest,
        origem: r.source,
        tipo: r.scheduleType,
        formato: r.format,
        estagio: r.stage?.name ?? null,
        fila: filas.get(r.id) ?? null,
        na_fila: filas.has(r.id),
        fila_desde:
          filas.has(r.id) && r.allocationPendingAt ? saoPauloDateOnly(r.allocationPendingAt) : null,
      }));
    },
  ),
  lista_visitas: lista(
    "admissions.byId",
    "Visita, experimental ou teste de nível (PLACEMENT) por data marcada.",
    async ({ tx, id, range }) => {
      const rows = await tx.entryVisit.findMany({
        where: { deletedAt: null, date: range, candidate: { deletedAt: null } },
        select: {
          id: true,
          candidateId: true,
          teacherId: true,
          classId: true,
          classSessionId: true,
          kind: true,
          status: true,
          date: true,
          startTime: true,
          endTime: true,
          assessment: { select: { correctedAt: true, stage: { select: { name: true } } } },
        },
      });
      return rows.map((r) => ({
        ...data(r.date),
        ...hora(r.startTime),
        fim: hora(r.endTime).hora,
        visita: id(r.id),
        interessado: id(r.candidateId),
        professor: id(r.teacherId),
        turma: id(r.classId),
        aula: id(r.classSessionId),
        tipo: r.kind,
        situacao: r.status,
        correcao: r.assessment?.correctedAt ? saoPauloDateOnly(r.assessment.correctedAt) : null,
        estagio: r.assessment?.stage?.name ?? null,
      }));
    },
  ),
  lista_ocorrencias: lista(
    "occurrences.list",
    "Ocorrência por data da aula ou do fato, sem relato.",
    async ({ tx, id, g }) => {
      const rows = await tx.pedagogicalOccurrence.findMany({
        where: occurrenceScope({ database: tx, staffUser: g.staffUser, now }),
        select: {
          id: true,
          studentId: true,
          status: true,
          category: true,
          occurredOn: true,
          occurredTime: true,
          createdAt: true,
          classSession: { select: { date: true, id: true, classId: true, startTime: true } },
        },
      });
      return rows.map((r) => {
        const time = r.classSession?.startTime ?? r.occurredTime;
        return {
          ...data(r.classSession?.date ?? r.occurredOn ?? saoPauloDateOnly(r.createdAt)),
          ...(time ? hora(time) : { hora: null, turno: null }),
          ocorrencia: id(r.id),
          aluno: id(r.studentId),
          aula: id(r.classSession?.id),
          turma: id(r.classSession?.classId),
          situacao: r.status,
          categoria: r.category,
        };
      });
    },
  ),
  lista_intervencoes: lista(
    "interventions.list",
    "Intervenção por data de realização, sem relato.",
    async ({ tx, id, g, range }) => {
      const rows = await tx.pedagogicalIntervention.findMany({
        where: {
          ...interventionScope({ database: tx, staffUser: g.staffUser, now }),
          performedOn: range,
        },
        select: { id: true, performedOn: true, studentId: true, responsibleId: true },
      });
      return rows.map((r) => ({
        ...data(r.performedOn),
        intervencao: id(r.id),
        aluno: id(r.studentId),
        colaborador: id(r.responsibleId),
      }));
    },
  ),
  lista_acompanhamentos: lista(
    "interventions.byId",
    "Acompanhamento de intervenção pela data do registro, sem relato.",
    async ({ tx, id, g }) => {
      const rows = await tx.pedagogicalFollowUp.findMany({
        where: {
          deletedAt: null,
          intervention: interventionScope({ database: tx, staffUser: g.staffUser, now }),
        },
        select: {
          id: true,
          createdAt: true,
          interventionId: true,
          recordedById: true,
          intervention: { select: { studentId: true } },
        },
      });
      return rows.map((r) => ({
        ...data(saoPauloDateOnly(r.createdAt)),
        acompanhamento: id(r.id),
        intervencao: id(r.interventionId),
        aluno: id(r.intervention.studentId),
        colaborador: id(r.recordedById),
      }));
    },
  ),
  lista_materiais: lista(
    "finance.studentMaterials",
    "Pedido de material por data de aquisição, quantidade de livros e valor cobrado.",
    async ({ tx, id }) => {
      const students = await tx.student.findMany({
        where: { deletedAt: null },
        select: { id: true },
      });
      const rows = await tx.materialOrder.findMany({
        where: studentMaterialSaleWhere(students.map((r) => r.id)),
        select: {
          stageCode: true,
          category: true,
          payment: true,
          chargedAmountCents: true,
          items: { select: { stageCode: true } },
          order: {
            select: {
              id: true,
              createdAt: true,
              contractId: true,
              contract: { select: { studentId: true } },
              payerId: true,
            },
          },
        },
      });
      return rows.map((r) => {
        const books = purchasedBooks(r.items, { stageCode: r.stageCode });
        return {
          ...data(saoPauloDateOnly(r.order.createdAt)),
          pedido: id(r.order.id),
          contrato: id(r.order.contractId),
          pagador: id(r.order.payerId),
          aluno: id(r.order.contract?.studentId),
          categoria: r.category,
          metodo: r.payment,
          livros: books.length,
          estagio: books.length === 1 ? books[0].stageCode : null,
          valor_reais: r.chargedAmountCents / 100,
        };
      });
    },
  ),
  lista_calendario: lista(
    "calendar.academic.year",
    "Dia fechado, semestre, interrupção (HOLIDAY para feriado) ou evento, pela data inicial.",
    async ({ tx, g }) => {
      const where = { deletedAt: null };
      const closed = await tx.schoolClosedDay.findMany({ where, select: { date: true } });
      const breaks = await tx.academicInterruption.findMany({
        where,
        select: { fromDate: true, throughDate: true, kind: true },
      });
      const events = await tx.academicEvent.findMany({
        where,
        select: { startsAt: true, endsAt: true },
      });
      return [
        ...closed.map((r) => ({
          ...data(r.date),
          fim: iso(r.date),
          tipo: "fechado",
          semestre: null,
        })),
        ...breaks.map((r) => ({
          ...data(r.fromDate),
          fim: iso(r.throughDate),
          tipo: r.kind,
          semestre: null,
        })),
        ...events.map((r) => ({
          ...data(saoPauloDateOnly(r.startsAt)),
          fim: saoPauloDateOnly(r.endsAt),
          tipo: "evento",
          semestre: null,
        })),
        ...g.periods.map((r) => ({
          ...data(r.startDate),
          fim: iso(r.endDate),
          tipo: "semestre",
          semestre: r.name,
        })),
      ];
    },
  ),
  lista_pendencias: lista(
    "dashboard.pending",
    "Item atual do Início por data exibida (pode faltar, não é necessariamente prazo).",
    async ({ tx, g, id }) => {
      const rows: Row[] = [];
      for (const kind of HOME_GROUPS) {
        const cap = homeGroupCapability(kind);
        if (cap && !holdsCapability(g.staffUser, cap)) continue;
        const group = await readHomePending(tx, {
          kind,
          page: 1,
          pageSize: 5001,
          period: "all",
          now,
        });
        if (group.items.length < group.total)
          throw new Feedback("Pendências incompletas. Consulte dashboard.pending por tipo.");
        for (const item of group.items) {
          const extra = item[pendingFields];
          rows.push({
            ...(item.date ? data(item.date) : { data: null, mes: null, dia_semana: null }),
            tipo: kind,
            area: group.area,
            pendencia: id("pendencia:" + kind + ":" + item.id),
            aluno: id(
              extra?.studentId ??
                (["health", "students", "documents", "contracts"].includes(kind)
                  ? item.id
                  : item.action.kind === "appointment"
                    ? item.action.studentId
                    : null),
            ),
            professor: id(extra?.teacherId),
            turma: id(extra?.classId),
            aula: id(item.action.kind === "lesson" ? item.action.id : null),
            contrato: id(kind === "renewals" ? item.id : null),
            agendamento: id(item.action.kind === "appointment" ? item.action.id : null),
            interessado: id(kind === "allocation" || kind === "placement" ? item.id : null),
            ocorrencia: id(kind === "occurrences" ? item.id : null),
            idade_dias: item.ageDays ?? null,
          });
        }
      }
      return rows;
    },
  ),
};
