import type { ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { TuitionChange } from "./restructure-schedule.js";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const CENTS_PER_REAL = 100;
const money = (cents: number): string =>
  currency.format(cents / CENTS_PER_REAL).replaceAll("\u00A0", " ");
const dateBR = (date: string): string => date.split("-").toReversed().join("/");

type Removed = TuitionChange["removed"][number];
type Moved = TuitionChange["moved"][number];

function removalText(line: Removed): string {
  return `Parcela ${line.sequenceNumber} removida: ${dateBR(line.dueDate)}, ${money(line.amountCents)}`;
}

function moveText(line: Moved): string {
  const changes: string[] = [];
  if (line.dueDate !== line.resultingDueDate)
    changes.push(`vencimento de ${dateBR(line.dueDate)} para ${dateBR(line.resultingDueDate)}`);
  if (line.nominalChangeCents !== 0)
    changes.push(`valor de ${money(line.amountCents)} para ${money(line.resultingAmountCents)}`);
  return `Parcela ${line.sequenceNumber}: ${changes.join(" e ")}`;
}

/** Every date and amount before and after, so staff can find the original ones later. */
export function changesText(tuition: TuitionChange[]): string {
  return tuition
    .flatMap(({ moved, removed, added }) => [
      ...moved.map((line) => moveText(line)),
      ...removed.map((line) => removalText(line)),
      ...added.map(
        (line) =>
          `Parcela ${line.sequenceNumber} criada: ${dateBR(line.dueDate)}, ${money(line.amountCents)}`,
      ),
    ])
    .join("; ");
}

/** Staff explain larger changes; one installment moved or removed explains itself. */
export function restructureReason(
  { reason, operations, extendEndsOn }: ContractRestructureConfirm,
  tuition: TuitionChange[],
): string {
  if (reason) return reason;
  const small =
    operations.length === 1 && !extendEndsOn && ["MOVE", "REMOVE"].includes(operations[0]!.type);
  const text = small && changesText(tuition);
  if (!text) throw badRequest("Informe o motivo do remanejamento.");
  return text;
}
