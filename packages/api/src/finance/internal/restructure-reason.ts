import type { ContractRestructureConfirm } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { Term, TuitionChange } from "./restructure-schedule.js";
import type { Shift } from "./restructure-shift.js";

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

function moveText(line: Moved, materialName: string | null): string {
  const changes: string[] = [];
  if (line.dueDate !== line.resultingDueDate)
    changes.push(`vencimento de ${dateBR(line.dueDate)} para ${dateBR(line.resultingDueDate)}`);
  if (line.nominalChangeCents !== 0)
    changes.push(`valor de ${money(line.amountCents)} para ${money(line.resultingAmountCents)}`);
  const name = materialName ? `${materialName}, parcela` : "Parcela";
  return `${name} ${line.sequenceNumber}: ${changes.join(" e ")}`;
}

function installmentTexts(tuition: TuitionChange[]): string[] {
  return tuition.flatMap(({ moved, removed, added, materialName }) => [
    ...moved.map((line) => moveText(line, materialName)),
    ...removed.map((line) => removalText(line)),
    ...added.map(
      (line) =>
        `Parcela ${line.sequenceNumber} criada: ${dateBR(line.dueDate)}, ${money(line.amountCents)}`,
    ),
  ]);
}

/** Every date and amount before and after, so staff can find the original ones later. */
export function changesText(tuition: TuitionChange[], { endsOn, resultingEndsOn }: Term): string {
  const term =
    endsOn && resultingEndsOn && endsOn !== resultingEndsOn
      ? [`Término do contrato de ${dateBR(endsOn)} para ${dateBR(resultingEndsOn)}`]
      : [];
  return [...installmentTexts(tuition), ...term].join("; ");
}

function shiftText({ movedCount, fromSequenceNumber, months, dueDay }: Shift): string {
  const count = movedCount === 1 ? "1 parcela" : `${movedCount} parcelas`;
  const unit = Math.abs(months) === 1 ? "mês" : "meses";
  const way = months > 0 ? "depois" : "antes";
  const changes = [
    ...(months === 0 ? [] : [`${Math.abs(months)} ${unit} ${way}`]),
    ...(dueDay === null ? [] : [`vencimento no dia ${dueDay}`]),
  ];
  return `${count} a partir da ${fromSequenceNumber}: ${changes.join(", ")}`;
}

/** Staff explain larger changes; one installment moved or removed explains itself. */
export function restructureReason(
  { reason, operations, extendEndsOn }: ContractRestructureConfirm,
  { tuition, shift }: { tuition: TuitionChange[]; shift: Shift | null },
): string {
  if (reason) return reason;
  if (shift && operations.length === 1) return shiftText(shift);
  const small =
    operations.length === 1 && !extendEndsOn && ["MOVE", "REMOVE"].includes(operations[0]!.type);
  const text = small && installmentTexts(tuition).join("; ");
  if (!text) throw badRequest("Informe o motivo do remanejamento.");
  return text;
}
