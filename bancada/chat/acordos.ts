import { grupo } from "./grupo.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { data, iso } from "../listas/base.js";
import { listar } from "../listas/index.js";
import { today } from "./fixture.js";
import { Feedback, type Gate } from "./gate.js";
import type { Row } from "./contract.js";

// Future app query. Keep the authorized finance projection as the source of balances.
// No free-text agreement reasons or snapshots leave the database.
async function eventsFor(g: Gate) {
  return withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    const individual = await tx.installmentAgreement.findMany({
      where: { installment: { deletedAt: null, order: { deletedAt: null, cancelledAt: null } } },
      select: {
        commandId: true,
        installmentId: true,
        effectiveDate: true,
        previousDueDate: true,
        newDueDate: true,
        actorId: true,
      },
      orderBy: { effectiveDate: "asc" },
    });
    const collective = await tx.contractRenegotiation.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        effectiveDate: true,
        actorId: true,
        adjustments: {
          where: {
            deletedAt: null,
            installment: { deletedAt: null, order: { deletedAt: null, cancelledAt: null } },
          },
          select: { installmentId: true },
        },
      },
    });
    return [
      ...individual.map((e) => ({
        key: e.commandId,
        kind: "parcela",
        date: iso(e.effectiveDate),
        actor: e.actorId,
        id: e.installmentId,
        old: iso(e.previousDueDate),
        due: e.newDueDate ? iso(e.newDueDate) : null,
      })),
      ...collective.flatMap((e) =>
        [...new Set(e.adjustments.map((a) => a.installmentId))].map((id) => ({
          key: e.id,
          kind: "contrato",
          date: iso(e.effectiveDate),
          actor: e.actorId,
          id,
          old: null,
          due: null,
        })),
      ),
    ];
  });
}
export async function classify(g: Gate, rows: Row[]) {
  const negotiated = new Set((await eventsFor(g)).map((e) => g.token(e.id)));
  return rows.map((r) => ({ ...r, grupo: grupo(r, negotiated) }));
}
export async function acordos(g: Gate, de?: string, ate?: string): Promise<Row[]> {
  const events = await eventsFor(g);
  if (!events.length) return [];
  const all = await listar(g, "lista_parcelas", {});
  if (all.cut) throw new Feedback("Parcelas incompletas para conferir acordos.");
  const byId = new Map(all.rows.map((r) => [r.parcela, r]));
  const negotiated = new Set(events.map((e) => g.token(e.id)));
  const rows: Row[] = [];
  for (const e of events) {
    if ((de && e.date < de) || (ate && e.date > ate)) continue;
    const p = byId.get(g.token(e.id));
    if (!p) throw new Feedback("Não foi possível conferir todas as parcelas do acordo.");
    const normal = all.rows.filter(
      (r) =>
        r.pagador === p.pagador &&
        p.pagador &&
        grupo(r, negotiated) === "normal" &&
        Number(r.saldo_reais) > 0,
    );
    const overdue = normal.filter((r) => Number(r.dias_atraso) > 0);
    const sum = (items: Row[]) =>
      items.reduce((s, r) => s + Math.round(Number(r.saldo_reais) * 100), 0) / 100;
    const dates = events
      .filter((a) => a.key === e.key)
      .map((a) => byId.get(g.token(a.id)))
      .filter((r) => r && Number(r.saldo_reais) > 0 && String(r.vencimento) >= today)
      .map((r) => String(r!.vencimento))
      .sort();
    rows.push({
      ...data(e.date),
      acordo: g.token(e.key),
      tipo_acordo: e.kind,
      negociador: g.token(e.actor),
      pagador: p.pagador,
      aluno: p.aluno,
      contrato: p.contrato,
      parcela: p.parcela,
      numero: p.numero,
      vencimento_anterior: e.old,
      vencimento_acordado: e.due,
      vencimento: p.vencimento,
      situacao: p.situacao,
      quitacao: p.quitacao,
      dias_atraso: p.dias_atraso,
      saldo_reais: p.saldo_reais,
      proximo_vencimento: dates[0] ?? null,
      mensalidades_abertas_reais: sum(normal),
      mensalidades_atrasadas_reais: sum(overdue),
    });
  }
  return rows;
}
