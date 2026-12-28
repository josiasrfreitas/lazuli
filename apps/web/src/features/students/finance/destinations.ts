import {
  creditOf,
  monthKey,
  type Charge,
  type LedgerFacts,
  type Spread,
} from "@lazuli/domain/student-ledger";
import { formatBRLFromCents as money } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { chargeLabel, nameOf, type Told } from "./texts";

const NAMED = 4;
const list = new Intl.ListFormat("pt-BR");
const month = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

/** A tuition is known by its month, with the year only when it is another one. */
function shortName(charge: Charge, today: string): string {
  if (charge.kind !== "TUITION") {
    const name = nameOf(charge, {});
    return name.charAt(0).toLowerCase() + name.slice(1);
  }
  const name = month.format(new Date(`${charge.due}T00:00:00Z`));
  const [year = ""] = monthKey(charge.due).split("-");
  return today.startsWith(year) ? name : formatMessage(copyPt.formatOf3, name, year);
}
function named(names: readonly string[]): string {
  const more = names.length - NAMED;
  return list.format(
    more > 1 ? [...names.slice(0, NAMED), formatMessage(copyPt.formatAndMore, more)] : names,
  );
}

/** Every charge the money was split among, for the history: the part of each and whose it is. */
export function sharedLabel(
  shares: readonly { charge: Charge; cents: number }[],
  { studentOf, told }: { studentOf: (chargeId: string) => string | null; told: Told },
): string {
  const parts = shares.map(({ charge, cents }) => {
    const student = studentOf(charge.id);
    const label = chargeLabel(charge, told).toLowerCase();
    return formatMessage(
      copyPt.deleteStudentFormatCharges,
      student ? formatMessage(copyPt.ledgerOfStudent, label, student) : label,
      money(cents),
    );
  });
  return named(parts);
}

type Input = {
  charge: Charge;
  before: LedgerFacts;
  after: LedgerFacts;
  spread: Spread<LedgerFacts> | null;
  /** What each of the other charges was still worth before this money. */
  owedOf: (chargeId: string) => number;
  studentOf: (chargeId: string) => string | null;
  today: string;
};
const given = (row: Pick<Charge, "credits">, from: string): number =>
  creditOf({ credits: row.credits.filter((credit) => credit.from === from) });

/** Where the money above this charge ends up, by name; null when it all stays here. */
export function destinationWords(input: Input): string | null {
  const { charge, before, after, spread, owedOf, studentOf, today } = input;
  const nameFor = (row: Charge): string => {
    const student = studentOf(row.id);
    const name = shortName(row, today);
    return student ? formatMessage(copyPt.ledgerOfStudent, name, student) : name;
  };
  const shares = spread?.shares ?? [];
  const whole = shares.filter((share) => share.cents >= owedOf(share.charge.id));
  const credited = after.charges.flatMap((row) => {
    const was = before.charges.find(({ id }) => id === row.id);
    const cents = given(row, charge.id) - (was ? given(was, charge.id) : 0);
    return cents > 0 ? [{ charge: row, cents }] : [];
  });
  const part = [...shares.filter((share) => !whole.includes(share)), ...credited];
  const total = part.reduce((sum, { cents }) => sum + cents, 0);
  const kept =
    after.enrollments.reduce((sum, row) => sum + given(row, charge.id), 0) -
    before.enrollments.reduce((sum, row) => sum + given(row, charge.id), 0);
  if (whole.length + part.length === 0 && kept <= 0) return null;
  const paid = named([copyPt.ledgerThisOne, ...whole.map((share) => nameFor(share.charge))]);
  const pattern = whole.length > 0 ? copyPt.ledgerPaysAllAndTakes : copyPt.ledgerPaysAndTakes;
  const words =
    part.length > 0
      ? formatMessage(pattern, paid, money(total), named(part.map((row) => nameFor(row.charge))))
      : formatMessage(copyPt.ledgerPaysThese, paid);
  return kept > 0 ? `${words} ${formatMessage(copyPt.ledgerKeptCredit, money(kept))}` : words;
}
