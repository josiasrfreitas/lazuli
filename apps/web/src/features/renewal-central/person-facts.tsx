import type { ReactElement, ReactNode } from "react";

import { Check, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Badge, Button, cn, DetailFact, DetailFacts, InlineSkeleton } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useStaffAccess } from "~/lib/staff-access-context";
import { SignatureValue } from "./signature";
import { dayMonth, exitReason, fullDate, SETTLED, type Person } from "./model";

const FACT =
  "lz-arrive flex h-8 items-center gap-2 font-display text-h3 font-medium lining-nums tabular-nums";
const PERCENT = 100;
const score = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function Value({
  children,
  alert = false,
  done = false,
}: {
  children: ReactNode;
  alert?: boolean;
  done?: boolean;
}): ReactElement {
  return (
    <span className={cn(FACT, alert && "text-warning")}>
      {done && <Check aria-hidden="true" className="size-4 text-success" />}
      {children}
      {alert && <TriangleAlert aria-label={copyPt.attention} className="size-4" />}
    </span>
  );
}

/** What is not known says so in its own place, with the way to where it is recorded. */
function Unknown({
  children,
  to,
}: {
  children: ReactNode;
  to?: { href: string; label: string } | undefined;
}): ReactElement {
  return (
    <span className="flex min-h-8 flex-wrap items-center gap-x-3">
      <span className="lz-arrive text-control text-muted-foreground">{children}</span>
      {to && (
        <Button nativeButton={false} render={<Link href={to.href} />} size="inline" variant="link">
          {to.label}
        </Button>
      )}
    </span>
  );
}

const financeOf = (person: Person): { href: string; label: string } => ({
  href: `/alunos/${person.studentId}?secao=financeiro`,
  label: copyPt.record2,
});

type Item = NonNullable<NonNullable<Person["entry"]>["enrollment" | "signature"]>;

function itemText(item: Item, signed: boolean): string {
  if (item.state === "waived") return copyPt.renewalWaived;
  if (SETTLED.has(item.state)) return signed ? copyPt.renewalSigned : copyPt.paid;
  if (!item.date) return copyPt.renewalNoDate;
  return formatMessage(
    item.state === "overdue" ? copyPt.renewalWasDue : copyPt.formatPayUpTo,
    dayMonth(item.date),
  );
}

function EntryFact({
  label,
  item,
  person,
  signed = false,
}: {
  label: string;
  item: Item | null;
  person: Person;
  signed?: boolean;
}): ReactElement {
  const restricted = !useStaffAccess().can("contracts-receivables");
  if (restricted)
    return (
      <DetailFact label={label}>
        <Unknown>{person.financeGap}</Unknown>
      </DetailFact>
    );
  if (signed && person.finance)
    return (
      <DetailFact label={label}>
        <SignatureValue finance={person.finance} />
      </DetailFact>
    );
  return (
    <DetailFact label={label}>
      {!item || item.state === "unknown" ? (
        <Unknown to={financeOf(person)}>{copyPt.renewalNoInformation}</Unknown>
      ) : (
        <Value alert={item.state === "overdue"} done={SETTLED.has(item.state)}>
          {itemText(item, signed)}
        </Value>
      )}
    </DetailFact>
  );
}

function EntryFacts({ person }: { person: Person }): ReactElement {
  const { entry } = person;
  return (
    <>
      <EntryFact item={entry?.enrollment ?? null} label={copyPt.enrollmentFee} person={person} />
      <EntryFact item={entry?.material ?? null} label={copyPt.materials} person={person} />
      <EntryFact item={entry?.signature ?? null} label={copyPt.contract} person={person} signed />
    </>
  );
}

/** The reason the server gave is the one that gets the sign: the limit is not applied here. */
const raised = ({ hold, warn }: Person, label: string): boolean =>
  [...hold, ...warn].includes(label);

const RENEWALS: Partial<Record<NonNullable<Person["renewal"]>, string>> = {
  unrecorded: copyPt.renewalUnrecorded,
};

function ContractFact({ person }: { person: Person }): ReactElement {
  const restricted = !useStaffAccess().can("contracts-receivables");
  const end = person.finance?.contractEnd;
  const about = person.renewal && RENEWALS[person.renewal];
  return (
    <DetailFact label={copyPt.contract}>
      {end ? (
        <span className="grid">
          <span className="flex min-h-8 flex-wrap items-center gap-x-2">
            <Value>{fullDate(end)}</Value>
            {person.renewal === "presumed" && <Badge>{copyPt.renewalPresumed}</Badge>}
          </span>
          {about && <span className="text-caption text-muted-foreground">{about}</span>}
        </span>
      ) : (
        <Unknown to={restricted ? undefined : financeOf(person)}>{person.financeGap}</Unknown>
      )}
    </DetailFact>
  );
}

function StudentFacts({ person }: { person: Person }): ReactElement {
  const { grade, attendance, sourceClassId, gaps } = person;
  // Offer to fill only what the server asks for: a school that does not record it is not missing it.
  const fill = (gap: string): { href: string; label: string } | undefined =>
    sourceClassId && gaps.includes(gap)
      ? { href: `/turmas/${sourceClassId}`, label: copyPt.renewalGoFill }
      : undefined;
  return (
    <>
      <DetailFact label={copyPt.grade}>
        {grade === null ? (
          <Unknown to={fill("Sem nota")}>{copyPt.renewalNoGradeYet}</Unknown>
        ) : (
          <Value alert={raised(person, copyPt.grade)}>{score.format(grade)}</Value>
        )}
      </DetailFact>
      <DetailFact label={copyPt.attendance}>
        {attendance === null ? (
          <Unknown to={fill("Sem frequência")}>{copyPt.renewalNoAttendanceYet}</Unknown>
        ) : (
          <Value alert={raised(person, copyPt.attendance)}>
            {Math.round(attendance * PERCENT)}%
          </Value>
        )}
      </DetailFact>
      <ContractFact person={person} />
    </>
  );
}

export function Facts({ person }: { person: Person | undefined }): ReactElement {
  return (
    <DetailFacts layout="columns">
      {person === undefined &&
        [copyPt.grade, copyPt.attendance, copyPt.contract].map((label) => (
          <DetailFact key={label} label={label}>
            <InlineSkeleton className="h-4 w-20" shape="block" />
          </DetailFact>
        ))}
      {person && (person.entry ? <EntryFacts person={person} /> : <StudentFacts person={person} />)}
    </DetailFacts>
  );
}

export function ExitFacts({ person: { exit, finance } }: { person: Person }): ReactElement | null {
  if (!exit) return null;
  const early = exit.lastDay !== null && exit.lastDay < (finance?.contractEnd ?? "");
  const facts: [string, ReactNode][] = [
    [copyPt.reason, exitReason(exit)],
    [copyPt.renewalLastDay, exit.lastDay && fullDate(exit.lastDay)],
    [copyPt.renewalInformedBy, exit.informedBy],
    [copyPt.pendingItem, exit.pending],
  ];
  return (
    <div className="lz-arrive border-t border-border-subtle pt-4">
      <DetailFacts layout="columns">
        {facts.map(
          ([label, value]) =>
            value && (
              <DetailFact key={label} label={label}>
                <Value>
                  {value}
                  {early && label === copyPt.renewalLastDay && (
                    <Badge variant="warning">{copyPt.renewalEarlyEnd}</Badge>
                  )}
                </Value>
              </DetailFact>
            ),
        )}
        {exit.signed !== null && (
          <DetailFact label={copyPt.document}>
            <Value done={exit.signed}>
              {exit.signed ? copyPt.renewalSigned : copyPt.renewalUnsigned}
            </Value>
          </DetailFact>
        )}
      </DetailFacts>
    </div>
  );
}
