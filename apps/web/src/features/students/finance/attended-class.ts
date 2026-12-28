import { planRegistrations, type RegistrationFacts } from "@lazuli/domain/registration-links";
import type { ClassStay, LedgerEnrollment } from "@lazuli/domain/student-ledger";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { enrollmentName } from "./texts";
import type { Ledger } from "./use-ledger-saving";

type Leaving = { enrollment: LedgerEnrollment; stay: ClassStay; today: string };

/** Only what decides where one class goes; the rest of the linking does not depend on it. */
function factsOf(
  others: readonly LedgerEnrollment[],
  { stay, periodEnd, today }: { stay: ClassStay; periodEnd: string; today: string },
): RegistrationFacts {
  return {
    today,
    contracts: others.flatMap(({ id, contractId, start, end, endedOn }) =>
      contractId
        ? [
            {
              id: contractId,
              registrationId: id,
              lost: false,
              renewedFromId: null,
              startsOn: start,
              endsOn: end,
              endedOn,
            },
          ]
        : [],
    ),
    stays: [{ id: stay.id, from: stay.from, exit: stay.to, periodEnd }],
    registrations: others.map(({ id, contractId, start, end, endedOn }) => ({
      id,
      startsOn: start,
      endsOn: end,
      endedOn,
      renewedFromId: null,
      automatic: false,
      withContract: contractId !== null,
      risk: false,
      inUse: true,
      edited: true,
    })),
    links: [],
    taken: [],
    placements: [],
  };
}

/** The last day of the class, when the page knows its semester. */
function periodEndOf(ledger: Ledger, { classId }: ClassStay): string | undefined {
  const semesterId = ledger.classes.find(({ id }) => id === classId)?.semesterId;
  return ledger.semesters.find(({ id }) => id === semesterId)?.end;
}

/** By the function that links on the server: the enrollment that gets the class, if it is certain. */
function destinationOf(
  ledger: Ledger,
  { enrollment, stay, today }: Leaving,
): { around: boolean; sure: LedgerEnrollment | null } {
  const others = ledger.enrollments.filter(({ id }) => id !== enrollment.id);
  const known = periodEndOf(ledger, stay);
  const plan = planRegistrations(factsOf(others, { stay, periodEnd: known ?? today, today }));
  const targets = plan.link.filter(({ reason }) => reason === "IN_TERM");
  const target = others.find(({ id }) => id === targets[0]?.registrationId);
  // The page shows no entry from before the enrollment, so an older one could coincide too.
  const older = stay.from === enrollment.start && others.some(({ start }) => start < stay.from);
  const doubtful = !known || older || targets.length > 1 || ledger.pending.length > 0;
  return {
    around:
      targets.length > 0 || plan.pending.some(({ reason }) => reason === "SIMULTANEOUS_CONTRACTS"),
    sure: target?.contractId && !doubtful ? target : null,
  };
}

/** What happens to a class that does not leave with the wrong record it was in. */
export function keptClassWords(ledger: Ledger, leaving: Leaving): string {
  const { enrollment, stay } = leaving;
  // Of a class already left, the page does not know whether the student ever attended it.
  if (!ledger.details.openStays[stay.id]?.attended)
    return formatMessage(copyPt.ledgerLeftClassStays, stay.name);
  const holder = ledger.enrollments.find(
    ({ id, classes }) => id !== enrollment.id && classes.some((row) => row.id === stay.id),
  );
  if (holder)
    return formatMessage(copyPt.ledgerAttendedStaysIn, stay.name, enrollmentName(holder, ledger));
  const { around, sure } = destinationOf(ledger, leaving);
  if (sure)
    return formatMessage(copyPt.ledgerAttendedMoves, stay.name, enrollmentName(sure, ledger));
  return formatMessage(
    around ? copyPt.ledgerAttendedMovesSomewhere : copyPt.ledgerAttendedStays,
    stay.name,
  );
}
