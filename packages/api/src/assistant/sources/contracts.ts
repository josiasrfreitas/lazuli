import { saoPauloDateOnly, type ContractFinancialStatus } from "@lazuli/domain";
import { contractSnapshot } from "../../finance/index.js";
import {
  category,
  day,
  field,
  limit,
  person,
  quantity,
  reference,
  type Source,
} from "./contract.js";
import { calendarDate, calendarFields, cents, complete, dateRange } from "./events.js";

const statuses = {
  INADIMPLENTE: "Com vencido",
  EM_DIA: "Em dia",
  QUITADO: "Quitado",
  SEM_SALDO: "Sem saldo",
  CANCELADO: "Cancelado",
} satisfies Record<ContractFinancialStatus, string>;
export const contracts: Source = {
  subject: "contratos",
  key: "lista_contratos",
  example: "situacao=EM_DIA",
  meaning:
    "Contrato por data do acordo. de e ate filtram a data do acordo. Vigentes hoje: vigencia=ACTIVE. No passado, use inicio <= data e fim >= data e (rescisao nula ou rescisao > data), sem limitar de e ate. rescisao vale para qualquer encerramento antecipado: conclusão, pausa ou desistência.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data do acordo e situação financeira atual.",
  },
  paths: ["finance.listContracts", "finance.listEnrollments"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    contrato: field("Contrato", reference),
    aluno: field("Aluno", person),
    pagador: field("Pagador", person),
    inicio: field("Início", day),
    fim: field("Fim", day),
    vigencia: field(
      "Vigência atual",
      category(["NOT_STARTED", "ACTIVE", "ENDED"], {
        NOT_STARTED: "Não iniciado",
        ACTIVE: "Vigente",
        ENDED: "Encerrado",
      }),
    ),
    rescisao: field("Encerrado antes do fim em", day),
    situacao: field("Situação financeira", category(Object.keys(statuses), statuses)),
    mensalidade_reais: field("Mensalidade", quantity("reais")),
    material_reais: field("Material", quantity("reais")),
    parcelas: field("Parcelas", quantity("count")),
  },
  async query(context) {
    const { tx, now, references, personIds } = context;
    const rows = await contractSnapshot(tx, {
      now,
      agreedOn: dateRange(context),
      students: personIds?.get("aluno"),
      payers: personIds?.get("pagador"),
      take: limit + 1,
    });
    return complete(rows).map((row) => ({
      ...calendarDate(row.agreedOn),
      contrato: references.token(row.id),
      aluno: references.token(row.student.id),
      pagador: references.token(row.payer.id),
      inicio: row.startsOn,
      fim: row.endsOn,
      vigencia: row.serviceStatus,
      rescisao: row.terminatedAt ? saoPauloDateOnly(row.terminatedAt) : null,
      situacao: row.status,
      mensalidade_reais: row.monthlyAmountCents / cents,
      material_reais: row.materialAmountCents / cents,
      parcelas: row.installmentCount,
    }));
  },
};
