import {
  assumedSemesterNames,
  lastDayOf,
  semestersWithComing,
} from "@lazuli/domain/registration-semesters";
import { formatBRLFromCents as money, formatDateOnlyBR as date } from "~/lib/format";
import {
  TERM_NAMES,
  creditOf,
  dayOf,
  monthsBetween,
  receivedOf,
  sameFacts,
  type Charge,
  type LedgerChange,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
  type LedgerTerms,
  type Postponed,
  type TermName,
  type StatementRow,
} from "@lazuli/domain/student-ledger";
export { addMonths } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { TooMuch } from "./sheet-state";
import type { UnfitCharge } from "./terms-fit";
import type { Ledger } from "./use-ledger-saving";

export const KIND_LABEL: Record<LedgerKind, string> = {
  TUITION: copyPt.tuitionPayment,
  ENROLLMENT_FEE: copyPt.enrollmentFee,
  MATERIAL: copyPt.book,
  OTHER: copyPt.chargeAdHoc,
};
export const TERM_LABEL: Record<TermName, string> = {
  lateFee: copyPt.contractTermsLateFee,
  interest: copyPt.ledgerInterestTerm,
  punctuality: copyPt.ledgerPunctualityTerm,
  discount: copyPt.ledgerDiscountTerm,
};

/** Both patterns take the count as `{0}`; the others follow. */
export function plural(
  count: number,
  [one, many, ...values]: readonly [one: string, many: string, ...values: string[]],
): string {
  return formatMessage(count === 1 ? one : many, count, ...values);
}

export function nameOf({ kind, description }: Pick<Charge, "kind" | "description">): string {
  return description ? `${KIND_LABEL[kind]} ${description}` : KIND_LABEL[kind];
}
export function chargeLabel(charge: Charge): string {
  return formatMessage(copyPt.formatOf3, nameOf(charge), date(charge.due));
}
type Period = Pick<LedgerEnrollment, "start" | "end"> & { endedOn?: string | null };
/** "2026.1", "2026.1 e 2026.2" or, with more of them, "2026.1 a 2027.1". */
export function semesterWords(period: Period & { semesters: readonly string[] }): string {
  const names =
    period.semesters.length > 0
      ? period.semesters
      : assumedSemesterNames({ start: period.start, end: lastDayOf(period) });
  const [first, last] = [names[0]!, names.at(-1)!];
  if (names.length === 1) return first;
  return formatMessage(
    names.length === 2 ? copyPt.ledgerTwoNames : copyPt.inicioAnswerMonths,
    first,
    last,
  );
}
export const semestersTitle = (period: Parameters<typeof semesterWords>[0]): string =>
  formatMessage(copyPt.formatEnrollment, semesterWords(period));

export type Naming = Pick<Ledger, "classes" | "semesters"> & {
  details: Pick<Ledger["details"], "semesters">;
};
type Named = Period & Pick<LedgerEnrollment, "id" | "classes">;
/** By its semesters; one that nobody saved yet has the ones it is going to be saved with. */
export function enrollmentName(enrollment: Named, ledger: Naming): string {
  const { id, start, classes } = enrollment;
  const end = lastDayOf(enrollment);
  const classSemesterIds = classes.flatMap(
    ({ classId }) => ledger.classes.find((row) => row.id === classId)?.semesterId ?? [],
  );
  const semesters =
    ledger.details.semesters[id] ??
    semestersWithComing({ start, end, classSemesterIds }, ledger.semesters).map(({ name }) => name);
  return semesterWords({ start, end, semesters });
}
export function enrollmentTitle(enrollment: Named, ledger: Naming): string {
  return formatMessage(copyPt.formatEnrollment, enrollmentName(enrollment, ledger));
}
const TOO_MUCH: Record<TooMuch["term"], string> = {
  discount: copyPt.ledgerDiscountOver,
  punctuality: copyPt.ledgerDiscountsOver,
  interest: copyPt.ledgerInterestOver,
};
/** Why the terms do not fit in the tuition. */
export function tooMuchWords({ term, monthly }: TooMuch): string {
  return formatMessage(TOO_MUCH[term], money(monthly));
}
/** Why a term does not fit in one charge. */
export function unfitWords({ term, cents, both, asked, agreed }: UnfitCharge): string {
  const words = {
    discount: copyPt.ledgerChargeFixedOver,
    punctuality: both ? copyPt.ledgerChargeBothOver : copyPt.ledgerChargePunctualOver,
    interest: copyPt.ledgerChargeInterestOver,
  };
  const whose = agreed ? copyPt.ledgerOfThisEnrollment : "";
  return formatMessage(words[term], whose, money(asked), money(cents));
}
export function pendingParts(
  enrollment: Pick<LedgerEnrollment, "endedOn" | "classes" | "agreed">,
): string[] {
  if (enrollment.endedOn) return [];
  return [
    ...(enrollment.classes.length === 0 ? [copyPt.noClass] : []),
    ...(enrollment.agreed ? [] : [copyPt.noContract]),
  ];
}

/** Late fee and interest by name, only the ones there are: "multa", "juros até hoje" or both. */
export function feesWords({ lateFee, interest }: { lateFee: number; interest: number }): string {
  if (interest <= 0) return copyPt.ledgerFeeOnly;
  return lateFee > 0 ? copyPt.ledgerFeeAndInterest : copyPt.ledgerInterestOnly;
}

const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const WHOLE = 100;
/** Money is what people type; the percentage is only read. */
export function shareText(cents: number | null, base: number | null): string | null {
  if (!cents || !base) return null;
  return `${percent.format((cents / base) * WHOLE)}%`;
}

type Moved = Omit<Postponed<LedgerFacts>, "ledger">;
function distanceWords({ from, to, count }: Moved): string {
  const months = monthsBetween(from, to);
  const day = dayOf(from) === dayOf(to) ? "" : formatMessage(copyPt.ledgerOnDay, dayOf(to));
  const one = count === 1;
  if (months === 0)
    return formatMessage(one ? copyPt.ledgerMovesToDay : copyPt.ledgerMoveToDay, dayOf(to));
  if (months === 1) return (one ? copyPt.ledgerMovesNextMonth : copyPt.ledgerMoveNextMonth) + day;
  const size = plural(Math.abs(months), [copyPt.ledgerMonthOne, copyPt.blocksMonths]);
  if (months > 0)
    return formatMessage(one ? copyPt.ledgerIsPostponed : copyPt.ledgerArePostponed, size) + day;
  return formatMessage(one ? copyPt.ledgerGoesBack : copyPt.ledgerGoBack, size) + day;
}
/** "6 parcelas passam para o mês seguinte; a matrícula vai até 05/02/2027." */
export function movedWords(moved: Moved): string {
  return formatMessage(
    moved.endMoved ? copyPt.ledgerMovedUntil : copyPt.ledgerMovedSameEnd,
    plural(moved.count, [copyPt.blocksInstallment, copyPt.formatInstallments]),
    distanceWords(moved),
    date(moved.end),
  );
}

type Line = {
  id: string;
  label: string;
  before: string;
  after: string;
  /** Several installments that changed alike, in one sentence. */
  text?: string;
};
const NOTHING = "–";
function termWords(value: number | null | undefined): string {
  if (value === undefined) return copyPt.ledgerSameAsEnrollment;
  return value === null ? copyPt.ledgerNotAgreed : money(value);
}
function receivedWords(charge: Charge): string {
  const last = charge.receipts.at(-1);
  if (last && receivedOf(charge) === 0) return copyPt.ledgerAllGivenBack;
  return last
    ? formatMessage(copyPt.ledgerReceivedOn, money(receivedOf(charge)), date(last.on))
    : NOTHING;
}
type Fields = Record<string, string>;
function chargeFields(charge: Charge): Fields {
  return {
    [copyPt.charge]: nameOf(charge),
    [copyPt.amount]: money(charge.cents),
    [copyPt.dueDate]: date(charge.due),
    [copyPt.received]: receivedWords(charge),
    [copyPt.waived]: money(charge.settled?.forgiven ?? 0),
    ...Object.fromEntries(
      TERM_NAMES.map((name) => [TERM_LABEL[name], termWords(charge.own[name])]),
    ),
    [copyPt.ledgerCredit]: money(creditOf(charge)),
    [copyPt.status]: charge.canceled ? copyPt.cancelledFeminine : copyPt.activeFeminine,
  };
}
function termsWords(terms: LedgerTerms | undefined, name: TermName): string {
  return termWords(terms?.[name] ?? null);
}
function enrollmentFields(enrollment: LedgerEnrollment): Fields {
  const terms = enrollment.rules.at(-1)?.terms;
  return {
    [copyPt.period]: formatMessage(
      copyPt.inicioAnswerMonths,
      date(enrollment.start),
      date(enrollment.end),
    ),
    [copyPt.class]: enrollment.classes.map(({ name }) => name).join(", ") || NOTHING,
    [copyPt.tuitionPayment]: enrollment.monthly === null ? NOTHING : money(enrollment.monthly),
    ...Object.fromEntries(TERM_NAMES.map((name) => [TERM_LABEL[name], termsWords(terms, name)])),
    [copyPt.status]: enrollment.endedOn
      ? formatMessage(copyPt.ledgerEndedOn, date(enrollment.endedOn))
      : copyPt.ledgerInForce,
    [copyPt.ledgerCredit]: money(creditOf(enrollment)),
  };
}
function differences(
  { id, what }: { id: string; what: string },
  [was, is]: [Fields | null, Fields | null],
): Line[] {
  if (!was && is)
    return [
      {
        id,
        label: what,
        before: NOTHING,
        after: what,
        text: formatMessage(copyPt.ledgerCreated, what),
      },
    ];
  if (!was || !is)
    return [{ id, label: what, before: copyPt.ledgerExisted, after: copyPt.ledgerRemoved }];
  return Object.keys(is)
    .filter((key) => was[key] !== is[key])
    .map((key) => ({
      id: `${id}:${key}`,
      label: `${what}, ${key.toLowerCase()}`,
      before: was[key] ?? NOTHING,
      after: is[key] ?? NOTHING,
    }));
}
export const lineWords = ({ label, before, after, text }: Line): string =>
  text ?? formatMessage(copyPt.ledgerBeforeAfter, label, before, after);

type Pair = LedgerChange["charges"][number];
function chargeLines({ id, before, after }: Pair): Line[] {
  const known = before ?? after;
  if (!known) return [];
  if (before && after)
    return differences({ id, what: chargeLabel(known) }, [
      chargeFields(before),
      chargeFields(after),
    ]);
  const amount = formatMessage(copyPt.ledgerAmountDue, money(known.cents), date(known.due));
  return [
    {
      id,
      label: nameOf(known),
      before: before ? amount : NOTHING,
      after: after ? amount : copyPt.ledgerRemoved,
    },
  ];
}
/** The same for every tuition that changed the same way, and null for what stands alone. */
function likeness({ before, after }: Pair): string | null {
  const known = before ?? after;
  if (known?.kind !== "TUITION") return null;
  if (!before || !after) return JSON.stringify([before === null, known.cents]);
  const [was, is] = [chargeFields(before), chargeFields(after)];
  return JSON.stringify(
    Object.keys(is).flatMap((key) => (was[key] === is[key] ? [] : [[key, was[key], is[key]]])),
  );
}
const isCanceling = ({ before, after }: Pair): boolean =>
  after?.canceled === true && !before?.canceled;
function togetherLines(pairs: Pair[]): Line[] {
  const [first] = pairs;
  if (!first || pairs.length === 1) return pairs.flatMap((pair) => chargeLines(pair));
  const dues = pairs.map(({ before, after }) => (before ?? after)!.due).toSorted();
  const [from, to] = [date(dues[0]), date(dues.at(-1))];
  const count = pairs.length;
  const { id, before, after } = first;
  const whole = (text: string): Line[] => [{ id, label: "", before: "", after: "", text }];
  if (!before && after)
    return whole(formatMessage(copyPt.ledgerTuitionAdded, count, money(after.cents), from, to));
  if (!after) return whole(formatMessage(copyPt.ledgerTuitionRemoved, count, from, to));
  const lines = differences(
    { id, what: formatMessage(copyPt.ledgerTuitionSpan, count, from, to) },
    [before && chargeFields(before), chargeFields(after)],
  );
  return lines.length === 1 && isCanceling(first)
    ? whole(formatMessage(copyPt.ledgerTuitionCanceled, count, from, to))
    : lines;
}
/** What a saved change did, value by value: the one there was and the one there is. */
export function changeLines(change: LedgerChange, ledger: Naming): Line[] {
  const alike = new Map<string, Pair[]>();
  for (const pair of change.charges) {
    const key = likeness(pair) ?? pair.id;
    alike.set(key, [...(alike.get(key) ?? []), pair]);
  }
  return [
    ...change.enrollments.flatMap(({ id, before, after }) => {
      const known = after ?? before;
      if (!known || sameFacts(before, after)) return [];
      return differences({ id, what: enrollmentTitle(known, ledger) }, [
        before && enrollmentFields(before),
        after && enrollmentFields(after),
      ]);
    }),
    ...[...alike.values()].flatMap((pairs) => togetherLines(pairs)),
  ];
}

/** What the same payment did to charges of other students. */
export function otherLines({ others }: Pick<Ledger["changes"][number], "others">): Line[] {
  return others.flatMap(({ studentId, studentName, before, after }) =>
    differences(
      {
        id: `${studentId}:${after.id}`,
        what: formatMessage(copyPt.ledgerOfStudent, chargeLabel(after), studentName),
      },
      [chargeFields(before), chargeFields(after)],
    ),
  );
}

/** Each part of the sum of a charge, in its panel and beside its price in the list. */
export const ROW_LABEL = {
  agreed: copyPt.agreed,
  discount: copyPt.ledgerDiscountRow,
  punctual: copyPt.ledgerPunctualityTerm,
  credit: copyPt.ledgerCredit,
  lateFee: copyPt.payLateFee,
  interest: copyPt.interestCharges,
  forgiven: copyPt.ledgerForgiven,
  canceled: copyPt.cancelledFeminine,
} as const satisfies Partial<Record<StatementRow["kind"], string>>;
