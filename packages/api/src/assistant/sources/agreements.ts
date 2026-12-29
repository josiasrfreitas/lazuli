import type { TransactionClient } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  activeAgreementInstallment,
  agreementHistoryInstallment,
  treatedBalance,
} from "../../finance/index.js";

import {
  category,
  dateLength,
  day,
  field,
  flag,
  limit,
  person,
  quantity,
  reference,
  SourceError,
  type Source,
  type SourcePerson,
  type ReadContext,
} from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";
import { installments, installmentRows } from "./installments.js";

type Event = {
  before: number;
  agreed: number;
  reduction: number;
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
  const installment = activeAgreementInstallment(personIds?.get("pagador"));
  const actors = personIds?.get("negociador");
  const filter = {
    effectiveDate: dateRange(context),
    ...(actors && { actorId: { in: [...actors] } }),
  };
  const individual = await tx.installmentAgreement.findMany({
    where: { ...filter, deletedAt: null, installment },
    select: {
      commandId: true,
      previousBalanceCents: true,
      reductionCents: true,
      installmentId: true,
      effectiveDate: true,
      createdAt: true,
      actorId: true,
      previousDueDate: true,
      newDueDate: true,
    },
    orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  const active = { deletedAt: null, installment };
  const collective = await tx.contractRenegotiation.findMany({
    where: { ...filter, deletedAt: null, adjustments: { some: active } },
    select: {
      id: true,
      newAmountCents: true,
      effectiveDate: true,
      createdAt: true,
      actorId: true,
      adjustments: { where: active, select: { installmentId: true, amountCents: true } },
    },
    take: limit + 1,
  });
  return complete([
    ...individual.map((row) => ({
      ...row,
      id: row.commandId,
      kind: "parcela",
      before: row.previousBalanceCents,
      reduction: row.reductionCents,
      agreed: treatedBalance(row.previousBalanceCents, row.reductionCents),
    })),
    ...collective.flatMap(({ adjustments, newAmountCents, ...row }) =>
      adjustments.map(({ installmentId, amountCents }) => ({
        ...row,
        kind: "contrato",
        installmentId,
        previousDueDate: null,
        newDueDate: null,
        before: newAmountCents - amountCents,
        reduction: -amountCents,
        agreed: newAmountCents,
      })),
    ),
  ]).toSorted(
    (left, right) =>
      left.effectiveDate.getTime() - right.effectiveDate.getTime() ||
      left.createdAt.getTime() - right.createdAt.getTime(),
  );
}
const fields = installments.columns;
async function negotiators(tx: TransactionClient): Promise<SourcePerson[]> {
  const individual = await tx.installmentAgreement.groupBy({
    by: ["actorId", "actorName"],
    where: { installment: agreementHistoryInstallment },
    orderBy: { actorId: "asc" },
    take: limit + 1,
  });
  const collective = await tx.contractRenegotiation.groupBy({
    by: ["actorId", "actorName"],
    where: {
      deletedAt: null,
      adjustments: { some: { deletedAt: null, installment: agreementHistoryInstallment } },
    },
    orderBy: { actorId: "asc" },
    take: limit + 1,
  });
  const names = new Map<string, Set<string>>();
  for (const { actorId, actorName } of [...individual, ...collective]) {
    const values = names.get(actorId) ?? new Set<string>();
    values.add(actorName);
    names.set(actorId, values);
  }
  if (individual.length > limit || collective.length > limit || names.size > limit)
    throw new SourceError("Muitos negociadores para proteger os nomes.", "read_too_many_rows");
  const users = await tx.user.findMany({
    where: { id: { in: [...names.keys()] } },
    select: { id: true, name: true, isEnabled: true, deletedAt: true },
    take: limit,
  });
  const actors = new Map(users.map((user) => [user.id, user]));
  return Array.from(names, ([id, history]) => {
    const actor = actors.get(id);
    const masked = !actor?.isEnabled || !!actor.deletedAt;
    return {
      id,
      name: actor?.name ?? [...history][0]!,
      formerNames: [...history],
      ...(masked && { maskOnly: true, scope: "negociador" }),
      kind: "COLABORADOR" as const,
    };
  });
}
export const agreementInstallments: Source = {
  subject: "parcelas dos acordos",
  key: "lista_parcelas_acordos",
  example: "tipo_acordo=parcela",
  meaning:
    "Uma linha por parcela afetada em cada acordo, inclusive negociações sucessivas da mesma parcela. São parcelas que também estão em lista_parcelas: nunca some as duas listas. so_adiou=true mudou só o vencimento, não é parcelamento nem desconto.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data efetiva do acordo e situação de hoje.",
  },
  paths: ["finance.installments", "finance.listContracts"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    acordo: field("Acordo", reference),
    tipo_acordo: field(
      "Tipo de acordo",
      category(["parcela", "contrato"], { parcela: "Parcela", contrato: "Contrato" }),
    ),
    so_adiou: field("Só mudou o vencimento", flag),
    negociador: field("Negociador", { ...person, people: negotiators, personKind: "COLABORADOR" }),
    pagador: fields.pagador!,
    aluno: fields.aluno!,
    contrato: fields.contrato!,
    parcela: fields.parcela!,
    saldo_reais: fields.saldo_reais!,
    vencida_em_aberto: fields.vencida_em_aberto!,
    numero: fields.numero!,
    vencimento_anterior: field("Vencimento anterior", day),
    vencimento_acordado: field("Vencimento acordado", day),
    vencimento: fields.vencimento!,
    situacao: fields.situacao!,
    quitacao: fields.quitacao!,
    dias_atraso: fields.dias_atraso!,
    anterior_reais: field("Valor anterior", quantity("reais")),
    acordado_reais: field("Valor acordado", quantity("reais")),
    desconto_reais: field("Redução", quantity("reais")),
    proximo_vencimento: field("Próximo vencimento", day),
  },
  async query(context) {
    const selected = await events(context);
    if (selected.length === 0) return [];
    const { references, now } = context;
    const rows = await installmentRows({ ...context, from: undefined, to: undefined }, [
      ...new Set(selected.map((event) => event.installmentId)),
    ]);
    const byId = new Map(rows.map((row) => [row.parcela, row]));

    const today = saoPauloDateOnly(now);

    const linked = selected.flatMap((event) => {
      const row = byId.get(references.token(event.installmentId));
      if (!row) {
        throw new SourceError("Não foi possível conferir todas as parcelas do acordo.");
      }
      const date = String(row.vencimento);
      return [{ event, row, next: row.em_aberto && date >= today ? date : null }];
    });
    return linked.map(({ event, row, next }) => {
      return {
        ...calendarDate(event.effectiveDate.toISOString().slice(0, dateLength)),
        acordo: references.token(event.id),
        tipo_acordo: event.kind,
        so_adiou: event.kind === "parcela" && event.reduction === 0 && event.newDueDate !== null,
        negociador: references.token(event.actorId, "negociador"),
        pagador: row.pagador!,
        aluno: row.aluno!,
        contrato: row.contrato!,
        parcela: row.parcela!,
        saldo_reais: row.saldo_reais!,
        vencida_em_aberto: row.vencida_em_aberto!,
        numero: row.numero!,
        vencimento_anterior: event.previousDueDate?.toISOString().slice(0, dateLength) ?? null,
        vencimento_acordado: event.newDueDate?.toISOString().slice(0, dateLength) ?? null,
        vencimento: row.vencimento!,
        situacao: row.situacao!,
        quitacao: row.quitacao!,
        dias_atraso: row.dias_atraso!,
        anterior_reais: event.before / cents,
        acordado_reais: event.agreed / cents,
        desconto_reais: event.reduction / cents,
        proximo_vencimento: next,
      };
    });
  },
};
