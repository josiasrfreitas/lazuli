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

/** The enrollments that say how their tuition is told: by the month, or by the total of the course. */
export type Told = { enrollments?: readonly Pick<LedgerEnrollment, "id" | "byTotal">[] };
const isByTotal = (id: string | null | undefined, { enrollments = [] }: Told): boolean =>
  enrollments.some((row) => row.id === id && row.byTotal === true);
type Known = Pick<Charge, "kind" | "description"> & { enrollmentId?: string | null | undefined };
export function nameOf({ kind, description, enrollmentId }: Known, told: Told): string {
  const name =
    kind === "TUITION" && isByTotal(enrollmentId, told) ? copyPt.installment : KIND_LABEL[kind];
  return description ? `${name} ${description}` : name;
}
const THIS: Record<LedgerKind, string> = {
  TUITION: copyPt.ledgerThisTuition,
  ENROLLMENT_FEE: copyPt.ledgerThisFee,
  MATERIAL: copyPt.ledgerThisBookCharge,
  OTHER: copyPt.ledgerThisCharge,
};
/** Heads what acts on the whole charge. */
export const thisCharge = ({ kind, enrollmentId }: Charge, told: Told): string =>
  kind === "TUITION" && isByTotal(enrollmentId, told) ? copyPt.ledgerThisInstallment : THIS[kind];
export function chargeLabel(charge: Charge, told: Told): string {
  return formatMessage(copyPt.formatOf3, nameOf(charge, told), date(charge.due));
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
} & Told;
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
const TOO_MUCH_OF_ONE: Record<TooMuch["term"], string> = {
  discount: copyPt.sheetDiscountOver,
  punctuality: copyPt.sheetDiscountsOver,
  interest: copyPt.sheetInterestOver,
};
const TOO_MUCH: Record<TooMuch["term"], string> = {
  discount: copyPt.ledgerDiscountOver,
  punctuality: copyPt.ledgerDiscountsOver,
  interest: copyPt.ledgerInterestOver,
};
/** Why the terms do not fit in the tuition. */
export function tooMuchWords({ term, monthly, byTotal }: TooMuch): string {
  return formatMessage((byTotal ? TOO_MUCH_OF_ONE : TOO_MUCH)[term], money(monthly));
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
function chargeFields(charge: Charge, told: Told): Fields {
  return {
    [copyPt.charge]: nameOf(charge, told),
    [copyPt.amount]: money(charge.cents),
    [copyPt.dueDate]: date(charge.due),
    [copyPt.received]: receivedWords(charge),
    [copyPt.waived]: money(charge.settled?.forgiven ?? 0),
    ...Object.fromEntries(
      TERM_NAMES.map((name) => [
        name === "discount" ? copyPt.ledgerOneOffDiscount : TERM_LABEL[name],
        termWords(charge.own[name]),
      ]),
    ),
    [copyPt.ledgerDiscountTitle]:
      [charge.discountTitle, ...charge.receipts.map((row) => row.forgivenTitle)]
        .filter(Boolean)
        .join(", ") || NOTHING,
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
    // By total the average installment was never agreed: `totalLine` says what was.
    ...(!enrollment.byTotal && {
      [copyPt.tuitionPayment]: enrollment.monthly === null ? NOTHING : money(enrollment.monthly),
    }),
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
function chargeLines({ id, before, after }: Pair, told: Told): Line[] {
  const known = before ?? after;
  if (!known) return [];
  if (before && after)
    return differences({ id, what: chargeLabel(known, told) }, [
      chargeFields(before, told),
      chargeFields(after, told),
    ]);
  const amount = formatMessage(copyPt.ledgerAmountDue, money(known.cents), date(known.due));
  return [
    {
      id,
      label: nameOf(known, told),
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
  const [was, is] = [chargeFields(before, {}), chargeFields(after, {})];
  return JSON.stringify(
    Object.keys(is).flatMap((key) => (was[key] === is[key] ? [] : [[key, was[key], is[key]]])),
  );
}
const isCanceling = ({ before, after }: Pair): boolean =>
  after?.canceled === true && !before?.canceled;
const MANY = {
  month: {
    added: copyPt.ledgerTuitionAdded,
    removed: copyPt.ledgerTuitionRemoved,
    span: copyPt.ledgerTuitionSpan,
    canceled: copyPt.ledgerTuitionCanceled,
  },
  total: {
    added: copyPt.ledgerInstallmentsAdded,
    removed: copyPt.ledgerInstallmentsRemoved,
    span: copyPt.formatInstallmentsFromTo,
    canceled: copyPt.ledgerInstallmentsCanceled,
  },
};
const wordsOf = ({ before, after }: Pair, told: Told): (typeof MANY)["month"] =>
  MANY[isByTotal((before ?? after)?.enrollmentId, told) ? "total" : "month"];
function togetherLines(pairs: Pair[], told: Told): Line[] {
  const [first] = pairs;
  if (!first || pairs.length === 1) return pairs.flatMap((pair) => chargeLines(pair, told));
  const dues = pairs.map(({ before, after }) => (before ?? after)!.due).toSorted();
  const [from, to] = [date(dues[0]), date(dues.at(-1))];
  const count = pairs.length;
  const { id, before, after } = first;
  const words = wordsOf(first, told);
  const whole = (text: string): Line[] => [{ id, label: "", before: "", after: "", text }];
  if (!before && after)
    return whole(formatMessage(words.added, count, money(after.cents), from, to));
  if (!after) return whole(formatMessage(words.removed, count, from, to));
  const lines = differences({ id, what: formatMessage(words.span, count, from, to) }, [
    before && chargeFields(before, told),
    chargeFields(after, told),
  ]);
  return lines.length === 1 && isCanceling(first)
    ? whole(formatMessage(words.canceled, count, from, to))
    : lines;
}
/** The total a course was agreed by, when it was: what its installments added up to. */
function totalLine(id: string, { charges }: LedgerChange): Line {
  const rows = charges.flatMap(({ after }) =>
    after?.kind === "TUITION" && after.enrollmentId === id && !after.canceled ? [after] : [],
  );
  const cents = money(rows.reduce((sum, row) => sum + row.cents, 0));
  const count = plural(rows.length, [copyPt.blocksInstallment, copyPt.formatInstallments]);
  const after = formatMessage(copyPt.ledgerReceivedOn, cents, count);
  return {
    id: `${id}:total`,
    label: copyPt.totalValue,
    before: NOTHING,
    after,
    text: `${copyPt.totalValue}: ${after}`,
  };
}
/** What a saved change did, value by value: the one there was and the one there is. */
export function changeLines(change: LedgerChange, ledger: Naming): Line[] {
  const told = {
    enrollments: change.enrollments.flatMap(({ after, before }) => after ?? before ?? []),
  };
  const names = { enrollments: [...told.enrollments, ...(ledger.enrollments ?? [])] };
  const alike = new Map<string, Pair[]>();
  for (const pair of change.charges) {
    const key = likeness(pair) ?? pair.id;
    alike.set(key, [...(alike.get(key) ?? []), pair]);
  }
  return [
    ...change.enrollments.flatMap(({ id, before, after }) => {
      const known = after ?? before;
      if (!known || sameFacts(before, after)) return [];
      return [
        ...differences({ id, what: enrollmentTitle(known, ledger) }, [
          before && enrollmentFields(before),
          after && enrollmentFields(after),
        ]),
        ...(after?.byTotal && !before?.byTotal ? [totalLine(id, change)] : []),
      ];
    }),
    ...[...alike.values()].flatMap((pairs) => togetherLines(pairs, names)),
  ];
}

/** What the same payment did to charges of other students. */
export function otherLines({ others }: Pick<Ledger["changes"][number], "others">): Line[] {
  return others.flatMap(({ studentId, studentName, before, after }) =>
    differences(
      {
        id: `${studentId}:${after.id}`,
        what: formatMessage(copyPt.ledgerOfStudent, chargeLabel(after, {}), studentName),
      },
      [chargeFields(before, {}), chargeFields(after, {})],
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
