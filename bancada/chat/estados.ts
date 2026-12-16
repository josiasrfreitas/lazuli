import type { Row } from "./contract.js";
import { today } from "./fixture.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { saoPauloDateOnly } from "../../packages/domain/src/session-time.js";
import type { Gate } from "./gate.js";

export const flags: Record<string, Record<string, string>> = {
  lista_rematriculas: {
    publicada: "b",
    publicada_em: "d",
    recusada: "b",
    recusada_em: "d",
    resposta: "t",
  },
  lista_agendamentos: { atendido: "b", cancelado: "b" },
  lista_reposicoes: { a_agendar: "b", compensada: "b" },
  lista_alunos: { matriculado_agora: "b" },
  lista_interessados: { com_matricula: "b" },
  lista_despesas: { em_aberto: "b", vencida_em_aberto: "b" },
  lista_parcelas: { grupo: "t", em_aberto: "b", vencida_em_aberto: "b" },
  lista_pagamentos: { estorno_integral: "b" },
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
      return { matriculado_agora: !!row.matricula };
    case "lista_interessados":
      return { com_matricula: !!row.matricula };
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
  return rows.map((r) => ({ ...r, ...renewal(index.get(r.aluno + "/" + r.semestre)) }));
}
