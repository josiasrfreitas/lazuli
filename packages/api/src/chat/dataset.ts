import type { StaffUser } from "../trpc/context.js";
import { missingCapability } from "../catalog/run.js";
import { validateDataset } from "../catalog/dataset.js";
import { receivables } from "../catalog/datasets/receivables.js";
import type { JsonValue } from "../catalog/definition.js";
import type { QueryOutputs } from "../catalog/model/query.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";

export type Plan = { access: StaffUser; read: ChatStore["dataset"]; selected: boolean };

export function datasetLine(plan?: Plan): string {
  if (!plan) return "";
  const identity = { staffUser: plan.access, client: "chat" } as const;
  if (missingCapability(identity, ["contracts-receivables"])) return "";
  const totals = !missingCapability(identity, ["revenue-totals"]);
  return [
    "recebiveis: " +
      receivables.grain +
      "; por vencimento; input com groupBy (lista distinta), measures (lista obrigatória), period opcional {from,to} AAAA-MM, sort {column,direction:asc|desc}, limit até 500.",
    totals
      ? "Dimensões mes,ano,origem,situacao,pagador,turma. Medidas parcela.saldo,parcela.parcelas,parcela.previsto,parcela.pagadores,parcela.ticket. Receita por turma: groupBy [turma], measures [parcela.previsto]. Ticket médio: previsto por pagador distinto, exige mes em groupBy e parcela.ticket em measures. Combine para ambas."
      : "Dimensões mes,ano,origem,situacao,pagador (obrigatório). Medidas parcela.saldo,parcela.parcelas.",
    "filters opcional [{column,operator:eq,value}] situacao OVERDUE|PAID|UPCOMING|DUE_THIS_MONTH ou pagador UUID. Para recebiveis termine na chamada. Nunca narre números.",
  ].join(" ");
}

// Keep source-qualified measures at the chat boundary. Only the ledger adapter uses short names.
const measures = new Map(
  Object.keys(receivables.measures).map((name) => ["parcela." + name, name]),
);
function ledgerColumn(value: JsonValue | undefined): string | null {
  if (typeof value !== "string") return null;
  return Object.hasOwn(receivables.dimensions, value) ? value : (measures.get(value) ?? null);
}
function ledgerInput(input: JsonValue): JsonValue {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Array.isArray(input.measures))
    return null;
  const sort = input.sort;
  return {
    ...input,
    measures: input.measures.map((value) =>
      typeof value === "string" ? (measures.get(value) ?? null) : null,
    ),
    ...(sort && typeof sort === "object" && !Array.isArray(sort)
      ? { sort: { ...sort, column: ledgerColumn(sort.column) } }
      : {}),
  };
}

export async function consultDataset(
  plan: Plan,
  call: { input: JsonValue; calls: ChatToolCallRecord[]; simulate: boolean },
): Promise<QueryOutputs> {
  plan.selected = true;
  const input = ledgerInput(call.input);
  const request = validateDataset({ staffUser: plan.access, client: "chat" }, input);
  const valid = !("status" in request);
  const result = valid && plan.read && !call.simulate ? await plan.read(plan.access, input) : null;
  call.calls.push({
    toolName: "recebiveis",
    dataClass: "contracts-receivables",
    outcome: result?.status === "ok" ? "ok" : "error",
    input: valid
      ? {
          dataset: request.dataset,
          groupBy: request.groupBy,
          measures: request.measures.map((name) => "parcela." + name),
          filters: request.filters.map((filter) => filter.column),
        }
      : {},
  });
  if (result?.status === "ok") return { forInterface: result, forModel: result.model };
  const message = "Consulta indisponível.";
  return { forInterface: { status: "invalid", message }, forModel: { code: "invalid", message } };
}
