import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { holdsCapability } from "../../packages/api/src/trpc/rbac.js";
import { Feedback, type Gate } from "./gate.js";
import type { Row } from "./contract.js";

const sources = new Map<string, "expenses" | "contracts-receivables">([
  ["lista_despesas", "expenses"],
  ["lista_saidas", "expenses"],
  ["lista_parcelas", "contracts-receivables"],
  ["lista_pagamentos", "contracts-receivables"],
  ["lista_recebimentos", "contracts-receivables"],
] as const);

export function proofAccess(actor: Pick<Gate["staffUser"], "role" | "client">, name: string) {
  const capability = sources.get(name);
  return capability && holdsCapability(actor, capability);
}

export function describeProofs(g: Gate, lists: Record<string, string>) {
  for (const name of sources.keys()) {
    if (!lists[name]) continue;
    if (!proofAccess(g.staffUser, name)) {
      delete lists[name];
      continue;
    }
    const scope =
      name === "lista_despesas" || name === "lista_parcelas"
        ? "dos pagamentos vinculados à parcela, mesmo com saldo aberto"
        : "do pagamento, conte uma vez por pagamento mesmo com várias alocações";
    lists[name] +=
      " tem_comprovante e quantidade_comprovantes indicam anexos " +
      scope +
      ". Sem acesso ao conteúdo.";
  }
}

export function attachCounts(rows: Row[], key: string, counts: ReadonlyMap<string, number>): Row[] {
  return rows.map((row) => {
    const count = counts.get(String(row[key])) ?? 0;
    return { ...row, tem_comprovante: count > 0, quantidade_comprovantes: count };
  });
}

// Future app query. Read only counts and linkage for the authorized rows.
export async function withProofs(g: Gate, name: string, rows: Row[]) {
  const capability = sources.get(name);
  if (!capability) return rows;
  if (!proofAccess(g.staffUser, name))
    throw new Feedback("Sem acesso aos comprovantes de pagamento.");
  if (!rows.length) return rows;
  const byInstallment = name === "lista_despesas" || name === "lista_parcelas";
  const key = byInstallment ? "parcela" : "pagamento";
  const ids = new Map<string, string>();
  for (const row of rows) {
    const ref = String(row[key]);
    const id = g.ids.get(ref);
    if (!id) throw new Feedback("Não foi possível verificar o vínculo do comprovante.");
    ids.set(id, ref);
  }
  const selected = { in: [...ids.keys()] };
  const counts = new Map<string, number>();
  function add(id: string, count: number) {
    const ref = ids.get(id)!;
    counts.set(ref, (counts.get(ref) ?? 0) + count);
  }
  await withChatToolRead(g.db, async (tx) => {
    await g.auth(tx);
    if (capability === "expenses") {
      // SupplierPaymentProof is unique per payment.
      if (!byInstallment) {
        const payments = await tx.supplierPaymentProof.findMany({
          where: { paymentId: selected, deletedAt: null, payment: { deletedAt: null } },
          select: { paymentId: true },
        });
        for (const p of payments) add(p.paymentId, 1);
      } else {
        const links = await tx.supplierPaymentAllocation.findMany({
          where: {
            installmentId: selected,
            deletedAt: null,
            payment: { deletedAt: null, proof: { is: { deletedAt: null } } },
          },
          select: { installmentId: true },
        });
        for (const link of links) add(link.installmentId, 1);
      }
    } else {
      const count = { select: { proofs: { where: { deletedAt: null } } } };
      if (!byInstallment) {
        const payments = await tx.paymentEntry.findMany({
          where: { id: selected, deletedAt: null },
          select: { id: true, _count: count },
        });
        for (const p of payments) add(p.id, p._count.proofs);
      } else {
        const links = await tx.paymentAllocation.findMany({
          where: { installmentId: selected, deletedAt: null, paymentEntry: { deletedAt: null } },
          select: { installmentId: true, paymentEntry: { select: { _count: count } } },
        });
        for (const link of links) add(link.installmentId, link.paymentEntry._count.proofs);
      }
    }
  });
  return attachCounts(rows, key, counts);
}
