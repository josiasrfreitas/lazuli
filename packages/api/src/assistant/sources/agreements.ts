import { saoPauloDateOnly } from "@lazuli/domain";
import { activeAgreementInstallment } from "../../finance/index.js";
import type { Row } from "../result.js";
import {
  category,
  dateLength,
  day,
  field,
  limit,
  person,
  quantity,
  reference,
  SourceError,
  type Source,
  type ReadContext,
} from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { installments } from "./installments.js";

type Event = {
  id: string;
  kind: string;
  actorId: string;
  effectiveDate: Date;
  installmentId: string;
  previousDueDate: Date | null;
  newDueDate: Date | null;
};
async function events(context: ReadContext): Promise<Event[]> {
  const { tx, personIds } = context;
  const actors = personIds?.get("negociador");
  const filter = {
    effectiveDate: dateRange(context),
    ...(actors && { actorId: { in: [...actors] } }),
  };
  const individual = await tx.installmentAgreement.findMany({
    where: { ...filter, installment: activeAgreementInstallment },
    select: {
      commandId: true,
      installmentId: true,
      effectiveDate: true,
      actorId: true,
      previousDueDate: true,
      newDueDate: true,
    },
    orderBy: { effectiveDate: "asc" },
    take: limit + 1,
  });
  const active = { deletedAt: null, installment: activeAgreementInstallment };
  const collective = await tx.contractRenegotiation.findMany({
    where: { ...filter, deletedAt: null, adjustments: { some: active } },
    select: {
      id: true,
      effectiveDate: true,
      actorId: true,
      adjustments: { where: active, select: { installmentId: true } },
    },
    take: limit + 1,
  });
  return complete([
    ...individual.map((row) => ({ ...row, id: row.commandId, kind: "parcela" })),
    ...collective.flatMap(({ adjustments, ...row }) =>
      Array.from(new Set(adjustments.map((item) => item.installmentId)), (installmentId) => ({
        ...row,
        kind: "contrato",
        installmentId,
        previousDueDate: null,
        newDueDate: null,
      })),
    ),
  ]);
}
function balances(rows: Row[]): Map<string, { open: number; late: number }> {
  const totals = new Map<string, { open: number; late: number }>();
  for (const row of rows) {
    if (row.grupo !== "normal" || !row.em_aberto) continue;
    const key = String(row.pagador);
    const item = totals.get(key) ?? { open: 0, late: 0 };
    const amount = Math.round(Number(row.saldo_reais) * cents);
    item.open += amount;
    if (row.vencida_em_aberto) item.late += amount;
    totals.set(key, item);
  }
  return totals;
}
const fields = installments.columns;
export const agreements: Source = {
  async people(tx) {
    const collective = await tx.contractRenegotiation.findMany({
      where: {
        deletedAt: null,
        adjustments: { some: { deletedAt: null, installment: activeAgreementInstallment } },
      },
      distinct: ["actorId"],
      select: { actorId: true },
    });
    const actors = await tx.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          { id: { in: collective.map((row) => row.actorId) } },
          { financialTreatments: { some: { installment: activeAgreementInstallment } } },
        ],
      },
      select: { id: true, name: true },
    });
    return actors.map((row) => ({ ...row, kind: "COLABORADOR" as const }));
  },
  subject: "acordos de pagamento",
  key: "lista_acordos",
  example: "tipo_acordo=parcela",
  meaning:
    "Renegociação por data do acordo e parcela afetada. Não confunda com contrato novo ou parcelamento comum. Saldo e atraso atuais. Mensalidades normais do pagador fora de acordos: conte só uma vez por pagador.",
  date: { column: "data", basis: "snapshot", meaning: "Data efetiva do acordo e saldos de hoje." },
  paths: ["finance.installments", "finance.listContracts"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    acordo: field("Acordo", reference),
    tipo_acordo: field(
      "Tipo de acordo",
      category(["parcela", "contrato"], { parcela: "Parcela", contrato: "Contrato" }),
    ),
    negociador: field("Negociador", person),
    pagador: fields.pagador!,
    aluno: fields.aluno!,
    contrato: fields.contrato!,
    parcela: fields.parcela!,
    numero: fields.numero!,
    vencimento_anterior: field("Vencimento anterior", day),
    vencimento_acordado: field("Vencimento acordado", day),
    vencimento: fields.vencimento!,
    situacao: fields.situacao!,
    quitacao: fields.quitacao!,
    dias_atraso: fields.dias_atraso!,
    saldo_reais: fields.saldo_reais!,
    proximo_vencimento: field("Próximo vencimento", day),
    mensalidades_abertas_reais: field("Mensalidades em aberto", quantity("reais")),
    mensalidades_atrasadas_reais: field("Mensalidades atrasadas", quantity("reais")),
  },
  async query(context) {
    const selected = await events(context);
    if (selected.length === 0) return [];
    const { references, now } = context;
    const rows = await installments.query({ ...context, from: undefined, to: undefined });
    const byId = new Map(rows.map((row) => [row.parcela, row]));
    const totals = balances(rows);
    const today = saoPauloDateOnly(now);
    const next = new Map<string, string>();
    const linked = selected.flatMap((event) => {
      const row = byId.get(references.token(event.installmentId));
      if (!row) {
        if (context.personIds?.has("pagador")) return [];
        throw new SourceError("Não foi possível conferir todas as parcelas do acordo.");
      }
      const date = String(row.vencimento);
      const current = next.get(event.id);
      if (row.em_aberto && date >= today && (!current || date < current)) next.set(event.id, date);
      return [{ event, row }];
    });
    return linked.map(({ event, row }) => {
      const total = totals.get(String(row.pagador));
      return {
        ...calendarDate(event.effectiveDate.toISOString().slice(0, dateLength)),
        acordo: references.token(event.id),
        tipo_acordo: event.kind,
        negociador: references.token(event.actorId),
        pagador: row.pagador!,
        aluno: row.aluno!,
        contrato: row.contrato!,
        parcela: row.parcela!,
        numero: row.numero!,
        vencimento_anterior: event.previousDueDate?.toISOString().slice(0, dateLength) ?? null,
        vencimento_acordado: event.newDueDate?.toISOString().slice(0, dateLength) ?? null,
        vencimento: row.vencimento!,
        situacao: row.situacao!,
        quitacao: row.quitacao!,
        dias_atraso: row.dias_atraso!,
        saldo_reais: row.saldo_reais!,
        proximo_vencimento: next.get(event.id) ?? null,
        mensalidades_abertas_reais: (total?.open ?? 0) / cents,
        mensalidades_atrasadas_reais: (total?.late ?? 0) / cents,
      };
    });
  },
};
