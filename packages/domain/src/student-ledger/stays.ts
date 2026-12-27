import type { LedgerEnrollment } from "./types.js";

const brDate = (iso: string): string => iso.split("-").toReversed().join("/");

type Stay = Pick<LedgerEnrollment["classes"][number], "name" | "from">;
type Period = Pick<LedgerEnrollment, "start" | "end">;
/** The date that does not fit, and the day the period would have to reach to take the class. */
export type StayOutside = { message: string; extend: Partial<Period> };

/** A class entered before or after the period, with the two ways out; null when it fits. */
export function stayOutside({ name, from }: Stay, { start, end }: Period): StayOutside | null {
  if (from >= start && from <= end) return null;
  const early = from < start;
  const side = early
    ? `antes do início da matrícula, em ${brDate(start)}`
    : `depois do fim da matrícula, em ${brDate(end)}`;
  return {
    message: `A entrada na turma ${name} é em ${brDate(from)}, ${side}. Estenda o período da matrícula ou corrija a entrada na turma.`,
    extend: early ? { start: from } : { end: from },
  };
}
