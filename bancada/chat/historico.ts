import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { purchasedBooks } from "../../packages/db/src/material-purchases.js";
import { data, iso } from "../listas/base.js";
import { listar } from "../listas/index.js";
import { Feedback, type Gate } from "./gate.js";
import type { Row } from "./contract.js";

// Future app query. Effective enrollment transitions, never expose free-form justifications.
export function movimentos(g: Gate, de?: string, ate?: string): Promise<Row[]> {
  return withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    const actions = await tx.enrollmentAction.findMany({
      where: {
        deletedAt: null,
        enrollment: { deletedAt: null, class: { deletedAt: null }, student: { deletedAt: null } },
        effectiveDate: {
          ...(de ? { gte: new Date(de) } : {}),
          ...(ate ? { lte: new Date(ate) } : {}),
        },
      },
      select: {
        id: true,
        kind: true,
        status: true,
        effectiveDate: true,
        previousDate: true,
        exitReason: true,
        enrollmentId: true,
        sourceEnrollmentId: true,
        enrollment: {
          select: { classId: true, studentId: true, exitReason: true, exitDate: true },
        },
        sourceEnrollment: { select: { classId: true } },
      },
      orderBy: { effectiveDate: "asc" },
    });
    return actions.map((a) => ({
      ...data(a.effectiveDate),
      movimento: g.token(a.id),
      aluno: g.token(a.enrollment.studentId),
      matricula: g.token(a.enrollmentId),
      turma: g.token(a.enrollment.classId),
      turma_anterior: a.sourceEnrollment ? g.token(a.sourceEnrollment.classId) : null,
      tipo: a.kind,
      situacao: a.status,
      motivo:
        a.exitReason ??
        (a.enrollment.exitDate?.getTime() === a.effectiveDate.getTime()
          ? a.enrollment.exitReason
          : null),
      data_anterior: a.previousDate ? iso(a.previousDate) : null,
    }));
  });
}
export async function visitas(g: Gate, range: Record<string, unknown>) {
  const [visits, people] = await Promise.all([
    listar(g, "lista_visitas", range),
    listar(g, "lista_interessados", {}),
  ]);
  if (visits.cut || people.cut) throw new Feedback("Lista incompleta de visitas ou interessados.");
  const index = new Map(people.rows.map((p) => [p.interessado, p]));
  return visits.rows.map((r) => ({
    ...r,
    matriculado: !!index.get(r.interessado)?.matricula,
    estagio_cadastro: index.get(r.interessado)?.estagio ?? null,
    situacao_cadastro: index.get(r.interessado)?.situacao ?? null,
    aluno: index.get(r.interessado)?.aluno ?? null,
  }));
}
export async function materiais(g: Gate, range: Record<string, unknown>) {
  const sales = await listar(g, "lista_materiais", range);
  if (sales.cut) throw new Feedback("Lista incompleta de materiais.");
  const ids = sales.rows.map((r) => g.resolve(String(r.pedido)));
  const titles = await withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    const orders = await tx.materialOrder.findMany({
      where: { orderId: { in: ids } },
      select: {
        orderId: true,
        name: true,
        stageCode: true,
        items: { select: { name: true, stageCode: true }, orderBy: { position: "asc" } },
      },
    });
    return new Map(
      orders.map((o) => [
        g.token(o.orderId),
        purchasedBooks(o.items, { name: o.name, stageCode: o.stageCode })
          .map((b) => g.token("livro:" + b.name, b.name, "LIVRO") + " (" + b.stageCode + ")")
          .join(", "),
      ]),
    );
  });
  return sales.rows.map((r) => ({ ...r, titulos: titles.get(String(r.pedido)) ?? null }));
}
