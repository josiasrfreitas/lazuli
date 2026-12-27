import type { ReactElement } from "react";

import Link from "next/link";

import { Badge, Button, DetailFact, InlineSkeleton } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { enrollmentTitle } from "~/features/students/finance/texts";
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

/** The book of the semester's stage: what was paid for another one does not settle it. */
function bookNotes(book: Due, bookMissing: boolean): Note[] {
  const known = dueNote(book, BOOK);
  if (!bookMissing) return known;
  return [
    ...known.filter(({ tone }) => tone !== "quiet"),
    { text: copyPt.contractsBookToBuy, tone: "neutral" },
  ];
}

/** Only who is coming in has to have a fee; for the others there may be none. */
function notesOf(
  { current, fee, book }: Enrollment,
  {
    entering,
    warnings,
    bookMissing,
  }: { entering: boolean; warnings: string[]; bookMissing: boolean },
): Note[] {
  const unsigned = !current?.agreed;
  const noFee: Note[] = entering && !fee ? [{ text: copyPt.noEnrollmentFee, tone: "neutral" }] : [];
  return [
    ...(unsigned ? [{ text: copyPt.noContract, tone: "warning" as const }] : []),
    ...(current ? [...noFee, ...dueNote(fee, FEE), ...bookNotes(book, bookMissing)] : []),
    ...warnings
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
          <Badge key={text} variant={tone}>
            {text}
          </Badge>
        ),
      )}
    </>
  );
}

export type Lacks = { warnings: readonly string[]; bookMissing: boolean };
type Props = {
  person: Person;
  /** Absent while it loads; null for who may not see contracts. */
  enrollment: Enrollment | null | undefined;
  /** What the formation says is still lacking for the semester. */
  lacks: Lacks;
};

function Told({
  person,
  enrollment,
  notes,
}: {
  person: Person;
  enrollment: Enrollment;
  notes: Note[];
}): ReactElement {
  const { semester, filter, view, list } = useLocation();
  const voltar = personHref(person.id, { semester, filter, view, list: list ?? undefined });
  const { current, last } = enrollment;
  const shown = current ?? last;
  const period =
    shown &&
    (current
      ? formatMessage(copyPt.inicioAnswerMonths, fullDate(shown.start), fullDate(shown.end))
      : formatMessage(copyPt.renewalDatedUntil, enrollmentTitle(shown), fullDate(shown.end)));
  return (
    <>
      {shown && (
        <Button
          className="min-h-0 text-foreground"
          nativeButton={false}
          render={<Link href={financeLink(person.studentId, { matricula: shown.id, voltar })} />}
          size="inline"
          variant="link"
        >
          {period}
        </Button>
      )}
      <Notes notes={notes} />
      {!current && person.renewal === "presumed" && (
        <span className="text-muted-foreground">{copyPt.renewalPresumed}</span>
      )}
    </>
  );
}

function titleOf(enrollment: Enrollment | null | undefined): string {
  if (!enrollment) return copyPt.enrollment;
  const { current, semester } = enrollment;
  return current ? enrollmentTitle(current) : formatMessage(copyPt.formatEnrollment, semester);
}

/** The enrollment in one line, as on the student page: short when nothing is missing. */
export function EnrollmentFact({ person, enrollment, lacks }: Props): ReactElement {
  const settled = person.exit !== null || person.finishing === "done";
  const plain = settled ? [] : lacks.warnings.map((reason) => plainReason(reason));
  const notes: Note[] = enrollment
    ? notesOf(enrollment, {
        entering: person.entry !== null,
        warnings: plain,
        bookMissing: lacks.bookMissing,
      })
    : plain.map((text) => ({ text, tone: "warning" }));
  return (
    <DetailFact label={titleOf(enrollment)} wide>
      {enrollment === undefined ? (
        <InlineSkeleton className="h-4 w-64" shape="block" />
      ) : (
        <span className="lz-arrive flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-control">
          {enrollment ? (
            <Told
              enrollment={enrollment}
              notes={settled ? notes.filter(({ tone }) => tone === "quiet") : notes}
              person={person}
            />
          ) : (
            <>
              <span className="text-muted-foreground">{person.financeGap}</span>
              <Notes notes={notes} />
            </>
          )}
        </span>
      )}
    </DetailFact>
  );
}
