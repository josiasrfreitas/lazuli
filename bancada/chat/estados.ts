import { currentEnrollmentWhere } from "../../packages/api/src/classes/read.js";
import type { Row } from "./contract.js";
import { today } from "./fixture.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { saoPauloDateOnly } from "../../packages/domain/src/session-time.js";
import type { Gate } from "./gate.js";

const proofFields = { tem_comprovante: "b", quantidade_comprovantes: "n" };
export const flags: Record<string, Record<string, string>> = {
  lista_rematriculas: {
    matriculado: "b",
    tem_proposta: "b",
    publicada: "b",
    publicada_em: "d",
    recusada: "b",
    recusada_em: "d",
    resposta: "t",
  },
  lista_agendamentos: { atendido: "b", cancelado: "b" },
  lista_reposicoes: { a_agendar: "b", compensada: "b" },
  lista_alunos: {
    cadastro_ativo: "b",
    matriculado_no_semestre_atual: "b",
    entrada_na_turma: "d",
    primeira_entrada_na_escola: "d",
    matriculado_agora: "b",
    matriculado: "b",
  },
  lista_interessados: { com_matricula: "b", matriculado: "b" },
  lista_despesas: { ...proofFields, em_aberto: "b", vencida_em_aberto: "b" },
  lista_parcelas: { ...proofFields, grupo: "t", em_aberto: "b", vencida_em_aberto: "b" },
  lista_recebimentos: proofFields,
  lista_saidas: proofFields,
  lista_pagamentos: { ...proofFields, estorno_integral: "b" },
  lista_turmas: { com_vaga: "b" },
  lista_horarios: { com_vaga: "b" },
};
export function states(name: string, row: Row): Row {
  switch (name) {
    case "lista_agendamentos":
      return { atendido: row.situacao === "ATTENDED", cancelado: row.situacao === "CANCELLED" };
    case "lista_reposicoes":
      return {
        a_agendar: Number(row.pendentes) > 0,
        compensada: Number(row.realizados) >= Number(row.minutos),
      };
    case "lista_alunos":
      return {
        cadastro_ativo: row.situacao === "ACTIVE",
        matriculado_agora: !!row.matricula,
        matriculado: !!row.matricula,
      };
    case "lista_interessados":
      return { com_matricula: !!row.matricula, matriculado: !!row.matricula };
    case "lista_parcelas":
      return {
        em_aberto: Number(row.saldo_reais) > 0,
        vencida_em_aberto: Number(row.saldo_reais) > 0 && Number(row.dias_atraso) > 0,
      };
    case "lista_despesas":
      return {
        em_aberto: Number(row.saldo_reais) > 0,
        vencida_em_aberto: Number(row.saldo_reais) > 0 && String(row.vencimento) < today,
      };
    case "lista_pagamentos":
      return { estorno_integral: Number(row.estorno_reais) > 0 && row.valor_reais === 0 };
    case "lista_turmas":
    case "lista_horarios":
      return { com_vaga: Number(row.vagas) > 0 };
    default:
      return {};
  }
}
type Evidence = { published: string[]; declined: string[] };
export function renewal(e?: Evidence): Row {
  const publicada_em = e?.published.sort()[0] ?? null;
  const recusada_em = e?.declined.sort()[0] ?? null;
  return {
    tem_proposta: !!e,
    publicada: !!publicada_em,
    publicada_em,
    recusada: !!recusada_em,
    recusada_em,
    resposta: publicada_em
      ? "aceita"
      : recusada_em
        ? "recusada"
        : e
          ? "sem resposta"
          : "não publicada",
  };
}
// Future app query. Same target semester and São Paulo day cutoff as the campaign read.
// Departure or an independent enrollment does not prove a proposal was declined or published.
export async function matriculados(g: Gate) {
  return withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    const rows = await tx.enrollment.findMany({
      where: currentEnrollmentWhere(new Date(today)),
      select: { studentId: true },
    });
    return new Set(rows.map((r) => g.token(r.studentId)));
  });
}
export async function renewals(g: Gate, rows: Row[]) {
  const proposals = await withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    return tx.semesterPlacement.findMany({
      where: { deletedAt: null, semester: { deletedAt: null }, student: { deletedAt: null } },
      select: {
        studentId: true,
        semester: { select: { name: true } },
        publishedAt: true,
        declinedAt: true,
      },
    });
  });
  const index = new Map<string, Evidence>();
  for (const p of proposals) {
    const key = g.token(p.studentId) + "/" + p.semester.name;
    const item = index.get(key) ?? { published: [], declined: [] };
    if (p.publishedAt && saoPauloDateOnly(p.publishedAt) <= today)
      item.published.push(saoPauloDateOnly(p.publishedAt));
    if (p.declinedAt && saoPauloDateOnly(p.declinedAt) <= today)
      item.declined.push(saoPauloDateOnly(p.declinedAt));
    index.set(key, item);
  }
  const active = await matriculados(g);
  return rows.map((r) => ({
    ...r,
    matriculado: active.has(String(r.aluno)),
    ...renewal(index.get(r.aluno + "/" + r.semestre)),
  }));
}

// Future app query. First valid enrollment in the school, irrespective of later class changes.
export async function entradas(g: Gate, rows: Row[]) {
  const { earliest, enrolled } = await withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    const studentId = { in: rows.map((r) => g.resolve(String(r.aluno))) };
    const earliest = await tx.enrollment.groupBy({
      by: ["studentId"],
      where: {
        deletedAt: null,
        studentId,
        class: { deletedAt: null },
        entryDate: { lte: new Date(today) },
        OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }],
      },
      _min: { entryDate: true },
    });
    // Match dashboard.activeStudents at today's cutoff, including its calendar boundary.
    const day = new Date(today);
    const members = g.current
      ? await tx.enrollment.findMany({
          where: {
            AND: [
              currentEnrollmentWhere(day),
              {
                studentId,
                OR: [{ exitReason: null }, { exitReason: { not: "CORRECTION" } }],
                class: {
                  deletedAt: null,
                  semester: { deletedAt: null, startDate: { lte: day }, endDate: { gte: day } },
                },
              },
            ],
          },
          select: { studentId: true },
        })
      : [];
    return { earliest, enrolled: new Set(members.map((m) => g.token(m.studentId))) };
  });
  const first = new Map(
    earliest.map((e) => [g.token(e.studentId), e._min.entryDate?.toISOString().slice(0, 10)]),
  );
  return rows.map(({ entrada, ...row }) => ({
    ...row,
    matriculado_no_semestre_atual: g.current ? enrolled.has(String(row.aluno)) : null,
    entrada_na_turma: entrada,
    primeira_entrada_na_escola: first.get(String(row.aluno)) ?? null,
  }));
}

export function reposicao(row: Row): Row {
  const { minutos, realizados, agendados, pendentes, ...rest } = row;
  return {
    ...rest,
    minutos_perdidos: minutos,
    minutos_repostos: realizados,
    minutos_agendados: agendados,
    minutos_livres: pendentes,
    minutos_por_realizar: Number(agendados) + Number(pendentes),
    ...states("lista_reposicoes", row),
  };
}
