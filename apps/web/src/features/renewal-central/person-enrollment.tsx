import type { ReactElement, ReactNode } from "react";

import Link from "next/link";

import { saoPauloDateOnly } from "@lazuli/domain";
import { Badge, Button, DetailFact, InlineSkeleton } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { semesterWords } from "~/features/students/finance/texts";
import { financeLink } from "~/features/students/finance-link";
import { plainReason } from "./formation";
import { personHref, useLocation } from "./location";
import { fullDate, type Person, type PersonDetail } from "./model";

type Enrollment = NonNullable<PersonDetail["enrollment"]>;
type Due = Enrollment["fee"];
type Words = Record<NonNullable<Due>["state"], string>;
type Note = { text: string; tone: "quiet" | "neutral" | "warning" };

const FEE: Words = {
  paid: copyPt.formationFeePaid,
  open: copyPt.formationFeeOpen,
  late: copyPt.formationFeeLate,
  canceled: copyPt.formationFeeCanceled,
};
const BOOK: Words = {
  paid: copyPt.formationBookPaid,
  open: copyPt.formationBookOpen,
  late: copyPt.formationBookLate,
  canceled: copyPt.formationBookCanceled,
};
const TONES = { paid: "quiet", canceled: "quiet", open: "neutral", late: "warning" } as const;

function dueNote(due: Due, words: Words): Note[] {
  if (!due) return [];
  const text = words[due.state];
  return [{ text: due.on ? formatMessage(text, fullDate(due.on)) : text, tone: TONES[due.state] }];
}

/** The charge of a book already sold, by its name when it has one. */
function soldNote(book: Due): Note[] {
  if (book?.state !== "late" || !book.name || !book.on) return dueNote(book, BOOK);
  const text = formatMessage(copyPt.formationBookNamedLate, book.name, fullDate(book.on));
  return [{ text, tone: "warning" }];
}

/**
 * The book of the semester's stage: what was paid for another one does not settle it, and one
 * already sold is a charge to receive, never a book to buy again.
 */
function bookNotes(
  { book, bookSold }: Enrollment,
  { bookMissing, stage }: Pick<Lacks, "bookMissing" | "stage">,
): Note[] {
  const known = soldNote(book);
  if (bookSold && !known.some(({ tone }) => tone !== "quiet"))
    return [{ text: copyPt.contractsBookUnpaid, tone: "warning" }];
  if (!bookMissing || bookSold) return known;
  return [
    ...known.filter(({ tone }) => tone !== "quiet"),
    {
      text: stage ? formatMessage(copyPt.formationBookToBuy, stage) : copyPt.contractsBookToBuy,
      tone: "warning",
    },
  ];
}

/** Only who is coming in has to have a fee; for the others there may be none. */
function notesOf(
  enrollment: Enrollment,
  { entering, warnings, ...books }: Lacks & { entering: boolean },
): Note[] {
  const { current, fee } = enrollment;
  const unsigned = !current?.agreed;
  const noFee: Note[] = entering && !fee ? [{ text: copyPt.noEnrollmentFee, tone: "neutral" }] : [];
  return [
    ...(unsigned ? [{ text: copyPt.noContract, tone: "warning" as const }] : []),
    ...(current ? [...noFee, ...dueNote(fee, FEE)] : []),
    ...bookNotes(enrollment, books),
    // The book already has its own note above.
    ...warnings
      .filter((text) => text !== copyPt.renewalNoMaterial)
      .filter((text) => !unsigned || text !== copyPt.renewalBlockContract)
      .map((text) => ({ text, tone: "warning" as const })),
  ];
}

function Notes({ notes }: { notes: Note[] }): ReactElement {
  const quiet = notes.filter(({ tone }) => tone === "quiet").map(({ text }) => text);
  return (
    <>
      {quiet.length > 0 && <span className="text-muted-foreground">{quiet.join(" · ")}</span>}
      {notes.map(({ text, tone }) =>
        tone === "quiet" ? null : (
          <Badge key={text} className="h-auto min-h-5.5 whitespace-normal" variant={tone}>
            {text}
          </Badge>
        ),
      )}
    </>
  );
}

export type Lacks = {
  warnings: readonly string[];
  bookMissing: boolean;
  /** Of the semester being formed, whose book is the one to buy. */
  stage?: string | null;
};
type Props = {
  person: Person;
  /** Absent while it loads; null for who may not see contracts. */
  enrollment: Enrollment | null | undefined;
  /** What the formation says is still lacking for the semester. */
  lacks: Lacks;
  /** The way to record the contract, beside the period that lacks it. */
  step?: ReactNode;
};

type Period = NonNullable<Enrollment["last"]>;
const LINE = "lz-arrive flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-control";

function PeriodLink({
  person,
  period,
  children,
}: {
  person: Person;
  period: Period;
  children: string;
}): ReactElement {
  const { semester, filter, view, list } = useLocation();
  const voltar = personHref(person.id, { semester, filter, view, list: list ?? undefined });
  return (
    <Button
      className="min-h-0 text-foreground"
      nativeButton={false}
      render={<Link href={financeLink(person.studentId, { matricula: period.id, voltar })} />}
      size="inline"
      variant="link"
    >
      {children}
    </Button>
  );
}

const datesOf = ({ start, end }: Period): string =>
  formatMessage(copyPt.inicioAnswerMonths, fullDate(start), fullDate(end));

/** The enrollment that does not reach the semester, apart from the one that is still to come. */
function BeforeFact({ person, last }: { person: Person; last: Period }): ReactElement {
  const running = last.end >= saoPauloDateOnly(new Date());
  return (
    <DetailFact
      label={formatMessage(
        running ? copyPt.formatCurrentEnrollment : copyPt.formatPastEnrollment,
        semesterWords(last),
      )}
    >
      <span className={LINE}>
        <PeriodLink period={last} person={person}>
          {datesOf(last)}
        </PeriodLink>
      </span>
    </DetailFact>
  );
}

type Known = NonNullable<Props["enrollment"]>;
function PeriodLine({
  person,
  enrollment: { current },
  notes,
  step,
}: Pick<Props, "person" | "step"> & { enrollment: Known } & Parameters<
    typeof Notes
  >[0]): ReactElement {
  return (
    <span className={LINE}>
      {current && (
        <PeriodLink period={current} person={person}>
          {datesOf(current)}
        </PeriodLink>
      )}
      <Notes notes={notes} />
      {!current && person.renewal === "presumed" && (
        <span className="text-muted-foreground">{copyPt.renewalPresumed}</span>
      )}
      {step}
    </span>
  );
}
function labelOf({ current, last, semester }: Known): string {
  const label = !current && last ? copyPt.formatNextPeriod : copyPt.formatEnrollment;
  return formatMessage(label, current ? semesterWords(current) : semester);
}

/** Each period in its own line, with what it lacks and the way to settle it beside it. */
export function EnrollmentFact({ person, enrollment, lacks, step }: Props): ReactElement {
  const settled = person.exit !== null || person.finishing === "done";
  const plain = settled ? [] : lacks.warnings.map((reason) => plainReason(reason));
  if (!enrollment)
    return (
      <DetailFact label={copyPt.enrollment} wide>
        {enrollment === undefined ? (
          <InlineSkeleton className="h-4 w-64" shape="block" />
        ) : (
          <span className={LINE}>
            <span className="text-muted-foreground">{person.financeGap}</span>
            <Notes notes={plain.map((text) => ({ text, tone: "warning" }))} />
            {step}
          </span>
        )}
      </DetailFact>
    );
  const { current, last } = enrollment;
  const all = notesOf(enrollment, { ...lacks, entering: person.entry !== null, warnings: plain });
  const notes = settled ? all.filter(({ tone }) => tone === "quiet") : all;
  return (
    <>
      {!current && last && <BeforeFact last={last} person={person} />}
      {(current ?? !settled) && (
        <DetailFact label={labelOf(enrollment)} wide>
          <PeriodLine enrollment={enrollment} notes={notes} person={person} step={step} />
        </DetailFact>
      )}
    </>
  );
}
