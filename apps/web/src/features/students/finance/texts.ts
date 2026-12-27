import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  TERM_NAMES,
  addMonths,
  creditOf,
  dayOf,
  monthsBetween,
  receivedOf,
  sameFacts,
  semesterOf,
  type Charge,
  type LedgerChange,
  type LedgerEnrollment,
  type LedgerKind,
  type LedgerTerms,
  type Postponed,
  type TermName,
} from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

export const KIND_LABEL: Record<LedgerKind, string> = {
  TUITION: copyPt.ledgerTuition,
  ENROLLMENT_FEE: copyPt.ledgerEnrollmentFee,
  MATERIAL: copyPt.ledgerBook,
  OTHER: copyPt.ledgerLoose,
};
export const TERM_LABEL: Record<TermName, string> = {
  lateFee: copyPt.ledgerLateFeeTerm,
  interest: copyPt.ledgerInterestTerm,
  punctuality: copyPt.ledgerPunctualityTerm,
  discount: copyPt.ledgerDiscountTerm,
};

/** Both patterns take the count as `{0}`; the others follow. */
export function plural(
  count: number,
  [one, many]: readonly [one: string, many: string],
  ...values: string[]
): string {
  return formatMessage(count === 1 ? one : many, count, ...values);
}

export function nameOf({ kind, description }: Pick<Charge, "kind" | "description">): string {
  return description ? `${KIND_LABEL[kind]} ${description}` : KIND_LABEL[kind];
}
export function chargeLabel(charge: Charge): string {
  return formatMessage(copyPt.ledgerChargeOf, nameOf(charge), date(charge.due));
}
export function enrollmentName({ start }: Pick<LedgerEnrollment, "start">): string {
  return semesterOf(start);
}
export function enrollmentTitle(enrollment: Pick<LedgerEnrollment, "start">): string {
  return formatMessage(copyPt.ledgerEnrollmentNamed, enrollmentName(enrollment));
}
export function pendingParts(enrollment: LedgerEnrollment): string[] {
  if (enrollment.endedOn) return [];
  return [
    ...(enrollment.classes.length === 0 ? [copyPt.ledgerWithoutClass] : []),
    ...(enrollment.agreed ? [] : [copyPt.ledgerWithoutContract]),
  ];
}

const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const WHOLE = 100;
/** Money is what people type; the percentage is only read. */
export function shareText(cents: number | null, base: number | null): string | null {
  if (!cents || !base) return null;
  return `${percent.format((cents / base) * WHOLE)}%`;
}

function distanceWords({ from, to, count }: Postponed<unknown>): string {
  const months = monthsBetween(from, to);
  const day = dayOf(from) === dayOf(to) ? "" : formatMessage(copyPt.ledgerOnDay, dayOf(to));
  const one = count === 1;
  if (months === 0)
    return formatMessage(one ? copyPt.ledgerMovesToDay : copyPt.ledgerMoveToDay, dayOf(to));
  if (months === 1) return (one ? copyPt.ledgerMovesNextMonth : copyPt.ledgerMoveNextMonth) + day;
  const size = plural(Math.abs(months), [copyPt.ledgerMonthOne, copyPt.ledgerMonthMany]);
  if (months > 0)
    return formatMessage(one ? copyPt.ledgerIsPostponed : copyPt.ledgerArePostponed, size) + day;
  return formatMessage(one ? copyPt.ledgerGoesBack : copyPt.ledgerGoBack, size) + day;
}
/** "6 parcelas passam para o mês seguinte; a matrícula vai até 05/02/2027." */
export function movedWords(moved: Postponed<unknown>): string {
  return formatMessage(
    moved.endMoved ? copyPt.ledgerMovedUntil : copyPt.ledgerMovedSameEnd,
    plural(moved.count, [copyPt.ledgerInstallmentOne, copyPt.ledgerInstallmentMany]),
    distanceWords(moved),
    date(moved.end),
  );
}

type Line = { id: string; label: string; before: string; after: string };
const NOTHING = "–";
function termWords(value: number | null | undefined): string {
  if (value === undefined) return copyPt.ledgerSameAsEnrollment;
  return value === null ? copyPt.ledgerNotAgreed : money(value);
}
function receivedWords(charge: Charge): string {
  const last = charge.receipts.at(-1);
  return last
    ? formatMessage(copyPt.ledgerReceivedOn, money(receivedOf(charge)), date(last.on))
    : NOTHING;
}
type Fields = Record<string, string>;
function chargeFields(charge: Charge): Fields {
  return {
    [copyPt.ledgerCharge]: nameOf(charge),
    [copyPt.ledgerAmount]: money(charge.cents),
    [copyPt.ledgerDue]: date(charge.due),
    [copyPt.ledgerReceived]: receivedWords(charge),
    ...Object.fromEntries(
      TERM_NAMES.map((name) => [TERM_LABEL[name], termWords(charge.own[name])]),
    ),
    [copyPt.ledgerCredit]: money(creditOf(charge)),
    [copyPt.ledgerSituation]: charge.canceled ? copyPt.ledgerCanceled : copyPt.ledgerActive,
  };
}
function termsWords(terms: LedgerTerms | undefined, name: TermName): string {
  return termWords(terms?.[name] ?? null);
}
function enrollmentFields(enrollment: LedgerEnrollment): Fields {
  const terms = enrollment.rules.at(-1)?.terms;
  return {
    [copyPt.ledgerPeriod]: formatMessage(
      copyPt.ledgerFromTo,
      date(enrollment.start),
      date(enrollment.end),
    ),
    [copyPt.ledgerClass]: enrollment.classes.map(({ name }) => name).join(", ") || NOTHING,
    [copyPt.ledgerTuition]: enrollment.monthly === null ? NOTHING : money(enrollment.monthly),
    ...Object.fromEntries(TERM_NAMES.map((name) => [TERM_LABEL[name], termsWords(terms, name)])),
    [copyPt.ledgerSituation]: enrollment.endedOn
      ? formatMessage(copyPt.ledgerEndedOn, date(enrollment.endedOn))
      : copyPt.ledgerInForce,
    [copyPt.ledgerCredit]: money(creditOf(enrollment)),
  };
}
function differences(id: string, what: string, [was, is]: [Fields | null, Fields | null]): Line[] {
  if (!was || !is) {
    const [before, after] = was ? [copyPt.ledgerExisted, copyPt.ledgerRemoved] : [NOTHING, what];
    return [{ id, label: what, before, after }];
  }
  return Object.keys(is)
    .filter((key) => was[key] !== is[key])
    .map((key) => ({
      id: `${id}:${key}`,
      label: `${what}, ${key.toLowerCase()}`,
      before: was[key] ?? NOTHING,
      after: is[key] ?? NOTHING,
    }));
}
/** What a saved change did, value by value: the one there was and the one there is. */
export function changeLines(change: LedgerChange): Line[] {
  return [
    ...change.enrollments.flatMap(({ id, before, after }) => {
      const known = after ?? before;
      if (!known || sameFacts(before, after)) return [];
      return differences(id, enrollmentTitle(known), [
        before && enrollmentFields(before),
        after && enrollmentFields(after),
      ]);
    }),
    ...change.charges.flatMap(({ id, before, after }) => {
      const known = before ?? after;
      if (!known) return [];
      const what = `${chargeLabel(known)}`;
      if (before && after)
        return differences(id, what, [chargeFields(before), chargeFields(after)]);
      const amount = formatMessage(copyPt.ledgerAmountDue, money(known.cents), date(known.due));
      return [
        {
          id,
          label: nameOf(known),
          before: before ? amount : NOTHING,
          after: after ? amount : copyPt.ledgerRemoved,
        },
      ];
    }),
  ];
}

export { addMonths };
