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
    where: { ...filter, installment },
    select: {
      commandId: true,
      previousBalanceCents: true,
      reductionCents: true,
      installmentId: true,
      effectiveDate: true,
      actorId: true,
      previousDueDate: true,
      newDueDate: true,
    },
    orderBy: { effectiveDate: "asc" },
    take: limit + 1,
  });
  const active = { deletedAt: null, installment };
  const collective = await tx.contractRenegotiation.findMany({
    where: { ...filter, deletedAt: null, adjustments: { some: active } },
    select: {
      id: true,
      newAmountCents: true,
      effectiveDate: true,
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
  ]);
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
    throw new SourceError("Muitos negociadores para proteger os nomes.");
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
export const agreements: Source = {
  subject: "acordos de pagamento",
  key: "lista_acordos",
  example: "tipo_acordo=parcela",
  meaning:
    "Renegociação por data do acordo e parcela afetada. Não confunda com contrato novo ou parcelamento comum. Valores históricos por parcela: saldo na tratativa individual, principal na contratual. Some acordado_reais para o valor renegociado. Para saldo atual, busque parcelas distintas em lista_parcelas por parcela; para mensalidades normais use grupo=normal por pagador.",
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
    negociador: field("Negociador", { ...person, people: negotiators, personKind: "COLABORADOR" }),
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
    const next = new Map<string, string>();
    const linked = selected.flatMap((event) => {
      const row = byId.get(references.token(event.installmentId));
      if (!row) {
        throw new SourceError("Não foi possível conferir todas as parcelas do acordo.");
      }
      const date = String(row.vencimento);
      const current = next.get(event.id);
      if (row.em_aberto && date >= today && (!current || date < current)) next.set(event.id, date);
      return [{ event, row }];
    });
    return linked.map(({ event, row }) => {
      return {
        ...calendarDate(event.effectiveDate.toISOString().slice(0, dateLength)),
        acordo: references.token(event.id),
        tipo_acordo: event.kind,
        negociador: references.token(event.actorId, "negociador"),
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
        anterior_reais: event.before / cents,
        acordado_reais: event.agreed / cents,
        desconto_reais: event.reduction / cents,
        proximo_vencimento: next.get(event.id) ?? null,
      };
    });
  },
};
