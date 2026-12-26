import type { ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { TuitionChange } from "./restructure-schedule.js";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const CENTS_PER_REAL = 100;
const money = (cents: number): string =>
  currency.format(cents / CENTS_PER_REAL).replaceAll("\u00A0", " ");
const dateBR = (date: string): string => date.split("-").toReversed().join("/");

function removalText({ removed }: TuitionChange): string | null {
  const [line] = removed;
  if (!line) return null;
  return `Parcela ${line.sequenceNumber} removida: ${dateBR(line.dueDate)}, ${money(line.amountCents)}`;
}

function moveText({ moved }: TuitionChange): string | null {
  const [line] = moved;
  if (!line) return null;
  const changes: string[] = [];
  if (line.dueDate !== line.resultingDueDate)
    changes.push(`vencimento de ${dateBR(line.dueDate)} para ${dateBR(line.resultingDueDate)}`);
  if (line.amountCents !== line.resultingAmountCents)
    changes.push(`valor de ${money(line.amountCents)} para ${money(line.resultingAmountCents)}`);
  return `Parcela ${line.sequenceNumber}: ${changes.join(" e ")}`;
}

/** Staff explain larger changes; one installment moved or removed explains itself. */
export function restructureReason(
  { reason, operations, extendEndsOn }: ContractRestructureConfirm,
  tuition: TuitionChange[],
): string {
  if (reason) return reason;
  const small =
    operations.length === 1 && !extendEndsOn && ["MOVE", "REMOVE"].includes(operations[0]!.type);
  const change = small ? tuition[0] : undefined;
  const text = change && (moveText(change) ?? removalText(change));
  if (!text) throw badRequest("Informe o motivo do remanejamento.");
  return text;
}
