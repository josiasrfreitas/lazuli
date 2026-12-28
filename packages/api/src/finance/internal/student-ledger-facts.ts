import {
  changesBetween,
  sameFacts,
  TERM_NAMES,
  termOf,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { LedgerCharge, LedgerEnrollment } from "@lazuli/validators";
import { dateBR, moneyBRL } from "./shared.js";

export type Facts = { enrollments: LedgerEnrollment[]; charges: LedgerCharge[] };
export type Settled = NonNullable<LedgerCharge["settled"]>;
type Credits = LedgerCharge["credits"];

const KINDS: Record<LedgerCharge["kind"], string> = {
  TUITION: "Mensalidade",
  ENROLLMENT_FEE: "Taxa de matrícula",
  MATERIAL: "Livro",
  OTHER: "Cobrança",
};
const FIELDS: Partial<Record<keyof LedgerCharge, string>> = {
  kind: "tipo",
  description: "descrição",
  enrollmentId: "matrícula",
  due: "vencimento",
  ofDay: "dia do vencimento",
  cents: "valor",
  own: "condições",
  credits: "crédito",
  receipts: "recebimentos",
  settled: "divisão do recebido",
  extended: "prazo dado",
  canceled: "cancelamento",
  bookKept: "livro que fica com o aluno",
  past: "cobrança antiga",
};
const ENROLLMENT_FIELDS: Partial<Record<keyof LedgerEnrollment, string>> = {
  contractId: "contrato",
  classes: "turmas",
  agreed: "contrato",
  start: "início",
  end: "fim",
  endedOn: "encerramento",
  monthly: "mensalidade",
  former: "mensalidades anteriores",
  rules: "condições",
  risk: "risco",
  credits: "crédito",
};
const PARTS: Record<keyof Settled, string> = {
  punctual: "desconto em dia",
  lateFee: "multa",
  interest: "multa e juros",
  forgiven: "perdoado",
  excess: "valor a mais",
  pending: "multa e juros em aberto",
};

export const chargeTitle = ({ kind, description, due }: LedgerCharge): string =>
  `${description || KINDS[kind]} de ${dateBR(due)}`;

const byText = (left: string, right: string): number => left.localeCompare(right);

function plainCredits(credits: Credits): Credits {
  const cents = new Map<string, number>();
  for (const row of credits) cents.set(row.from, (cents.get(row.from) ?? 0) + row.cents);
  return [...cents]
    .map(([from, total]) => ({ from, cents: total }))
    .toSorted((left, right) => byText(left.from, right.from));
}

function plainOwn(
  charge: LedgerCharge,
  enrollment: LedgerEnrollment | undefined,
): LedgerCharge["own"] {
  const followed = { ...charge, own: {} };
  const own: LedgerCharge["own"] = {};
  for (const name of TERM_NAMES) {
    const value = charge.own[name];
    if (value === undefined) continue;
    const follows = termOf({ charge: followed, enrollment }, name);
    // No discount and a discount of zero ask for the same money.
    if (name === "discount" ? (value ?? 0) === (follows ?? 0) : value === follows) continue;
    own[name] = value;
  }
  return own;
}

/** Late fee and interest are compared together: a payment only says how much of both came in. */
function plainSettled({ settled, receipts }: LedgerCharge): Settled | null {
  if (!settled || receipts.length === 0) return null;
  const { lateFee, interest, ...rest } = settled;
  return { ...rest, lateFee: 0, interest: lateFee + interest };
}

function plainCharge(
  { bookKept, ...charge }: LedgerCharge,
  enrollment: LedgerEnrollment | undefined,
): LedgerCharge {
  return {
    ...charge,
    // Only a canceled book can be kept.
    ...(bookKept && charge.canceled && charge.kind === "MATERIAL" && { bookKept }),
    own: plainOwn(charge, enrollment),
    credits: plainCredits(charge.credits),
    receipts: charge.receipts.toSorted(
      (left, right) => byText(left.on, right.on) || byText(left.id, right.id),
    ),
    settled: plainSettled(charge),
  };
}

/** The same facts always written the same way, so two of them can be compared. */
export function plainFacts({ enrollments, charges }: Facts): Facts {
  const known = new Map(enrollments.map((row) => [row.id, row]));
  return {
    enrollments: enrollments.map((row) => ({
      ...row,
      classes: row.classes.toSorted(
        (left, right) => byText(left.from, right.from) || byText(left.id, right.id),
      ),
      credits: plainCredits(row.credits),
    })),
    charges: charges.map((row) => plainCharge(row, known.get(row.enrollmentId ?? ""))),
  };
}

/**
 * The same receipts told apart in another way between late fee and interest. The sum is the same, so
 * the comparison of plain facts does not see it.
 */
export const movesSplit = (now: LedgerCharge | null, wanted: LedgerCharge | null): boolean =>
  Boolean(now?.settled && wanted?.settled) &&
  now!.settled!.lateFee !== wanted!.settled!.lateFee &&
  sameFacts(plainCharge(now!, undefined).receipts, plainCharge(wanted!, undefined).receipts);

const facts = ({ enrollments, charges }: Facts): LedgerFacts => ({ enrollments, charges });

type Change = {
  charges: { id: string; before: LedgerCharge | null; after: LedgerCharge | null }[];
  enrollments: { id: string; before: LedgerEnrollment | null; after: LedgerEnrollment | null }[];
};
export const factsChange = (before: Facts, after: Facts): Change =>
  changesBetween(facts(before), facts(after)) as Change;

function moneyText(cents: number): string {
  return cents === 0 ? "nada" : moneyBRL(cents);
}

function settledDifference(wanted: Settled | null, found: Settled | null): string {
  if (!wanted || !found) return "divisão do recebido";
  return (Object.keys(PARTS) as (keyof Settled)[])
    .filter((name) => wanted[name] !== found[name])
    .map(
      (name) =>
        `${PARTS[name]} ${moneyText(wanted[name])} na prévia e ${moneyText(found[name])} no sistema`,
    )
    .join(", ");
}

function chargeDifference(wanted: LedgerCharge, found: LedgerCharge): string {
  const names = (Object.keys(FIELDS) as (keyof LedgerCharge)[]).filter(
    (name) => !sameFacts(wanted[name], found[name]),
  );
  return names
    .map((name) =>
      name === "settled"
        ? settledDifference(wanted.settled, found.settled)
        : (FIELDS[name] ?? name),
    )
    .join(", ");
}

function enrollmentDifference({ before, after }: Change["enrollments"][number]): string {
  const title = `Matrícula de ${dateBR((before ?? after)!.start)}`;
  if (!before) return `${title}: não estava na prévia`;
  if (!after) return `${title}: não ficou gravada`;
  const names = (Object.keys(ENROLLMENT_FIELDS) as (keyof LedgerEnrollment)[])
    .filter((name) => !sameFacts(before[name], after[name]))
    .map((name) => ENROLLMENT_FIELDS[name]);
  return `${title}: ${[...new Set(names)].join(", ")}`;
}

const SHOWN = 3;
/** What the books say that the preview did not; empty when they are the same. */
export function factsDifference(wanted: Facts, found: Facts): string {
  const { charges, enrollments } = factsChange(plainFacts(wanted), plainFacts(found));
  const lines = [
    ...charges.map(({ before, after }) => {
      if (!before) return `${chargeTitle(after!)}: não estava na prévia`;
      if (!after) return `${chargeTitle(before)}: não ficou gravada`;
      return `${chargeTitle(before)}: ${chargeDifference(before, after)}`;
    }),
    ...enrollments.map((pair) => enrollmentDifference(pair)),
  ];
  const more = lines.length > SHOWN ? ` E mais ${lines.length - SHOWN}.` : "";
  return (
    lines
      .slice(0, SHOWN)
      .map((line) => `${line}.`)
      .join(" ") + more
  );
}
