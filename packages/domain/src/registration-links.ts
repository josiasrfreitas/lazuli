import {
  follows,
  isDated,
  isReversed,
  lastDay,
  mayOverlap,
  overlap,
  type Dates,
  type Term,
} from "@lazuli/domain/registration-dates";
import {
  planRisks,
  restsOnRisk,
  type OpenPlacement,
  type RiskPlan,
} from "@lazuli/domain/registration-risks";

type ClassStay = {
  id: string;
  from: string;
  /** The day the student left, already out of the class. */
  exit: string | null;
  periodEnd: string;
};
export type RegistrationFacts = {
  today: string;
  contracts: {
    id: string;
    registrationId: string | null;
    /** Its registration was deleted, which is for a person to look at. */
    lost: boolean;
    renewedFromId: string | null;
    startsOn: string | null;
    endsOn: string | null;
    /** The day it was terminated, already out of force. */
    endedOn: string | null;
  }[];
  stays: ClassStay[];
  /** Only the live ones; "taken" has the ids of the deleted. */
  registrations: {
    id: string;
    startsOn: string | null;
    endsOn: string | null;
    endedOn: string | null;
    renewedFromId: string | null;
    automatic: boolean;
    withContract: boolean;
    risk: boolean;
    /** Something rests on it: a charge, a renewal or an edit by staff. */
    inUse: boolean;
    edited: boolean;
  }[];
  /** Without a reason, staff made the link. */
  links: { registrationId: string; enrollmentId: string; reason: string | null }[];
  taken: string[];
  /** The proposals of semesters that did not end. */
  placements: OpenPlacement[];
};
type Registration = RegistrationFacts["registrations"][number];
type Contract = RegistrationFacts["contracts"][number];
type Period = Pick<Registration, "id" | "startsOn" | "endsOn" | "endedOn" | "renewedFromId">;
type Link = { registrationId: string; enrollmentId: string };
export type RegistrationPending = {
  kind: "class" | "contract";
  id: string;
  reason:
    | "SIMULTANEOUS_CONTRACTS"
    | "CONTRACT_WITHOUT_DATES"
    | "CONTRACT_DATES_REVERSED"
    | "REGISTRATION_DELETED"
    | "REGISTRATION_WAITING"
    | "REGISTRATION_WITHOUT_CLASS"
    | "DATES_REVERSED";
  contracts: string[];
};
export type RegistrationPlan = {
  create: (Period & { contractId: string | null; reason: string })[];
  /** Contracts that arrived for a registration that was waiting for one. */
  attach: { contractId: string; registrationId: string; byHand: boolean }[];
  update: Period[];
  drop: string[];
  link: (Link & { reason: string })[];
  unlink: Link[];
  /** What is not certain stays as it is, for a person to decide. */
  pending: RegistrationPending[];
} & RiskPlan;
type Work = {
  facts: RegistrationFacts;
  plan: RegistrationPlan;
  /** Registrations without a contract that are not merely the shadow of a class. */
  waiting: Registration[];
  registrationOf: Map<string, string>;
  terms: Term[];
};

const UNKNOWN: Dates = { start: null, end: null };
/** Reversed dates say as little as missing ones. */
const datesOf = (row: Pick<Registration, "startsOn" | "endsOn" | "endedOn">): Dates =>
  isReversed(row) ? UNKNOWN : { start: row.startsOn, end: lastDay(row) };
/** Whoever leaves on the day of the entry was still there that day. */
const stayTerm = ({ id, from, exit, periodEnd }: ClassStay): Term => {
  const end = lastDay({ endsOn: periodEnd, endedOn: exit }) ?? from;
  return { id, start: from, end: end < from ? from : end };
};

/**
 * What the registrations of one student should be, from the contracts and classes on record, as a
 * difference from what is saved. The page, every write and the deploy script all ask this one
 * function. Applied after any change, it leaves the same as from scratch, except for what staff
 * did, which it never takes back.
 */
export function planRegistrations(facts: RegistrationFacts): RegistrationPlan {
  const plan: RegistrationPlan = {
    create: [],
    attach: [],
    update: [],
    drop: [],
    link: [],
    unlink: [],
    pending: [],
    raise: [],
    flags: [],
  };
  const byHand = new Set(
    facts.links.filter(({ reason }) => reason === null).map((link) => link.registrationId),
  );
  const waiting = facts.registrations.filter(
    (row) =>
      !row.withContract &&
      (!row.automatic || row.inUse || byHand.has(row.id) || restsOnRisk(facts, row)),
  );
  const work: Work = { facts, plan, waiting, registrationOf: new Map(), terms: [] };
  for (const contract of facts.contracts) placeContract(work, contract);
  work.terms = termsOf(work);
  const wanted = placeStays(work);
  planPeriods(work, wanted);
  planLinks(work, wanted);
  return { ...plan, ...planRisks(facts, plan) };
}

function placeContract({ facts, plan, waiting, registrationOf }: Work, contract: Contract): void {
  const { id, registrationId, lost } = contract;
  const review = (reason: RegistrationPending["reason"]): void => {
    plan.pending.push({ kind: "contract", id, reason, contracts: [] });
  };
  if (isReversed(contract)) review("CONTRACT_DATES_REVERSED");
  if (registrationId) {
    registrationOf.set(id, registrationId);
    return;
  }
  const dates = datesOf(contract);
  const around = waiting.filter((row) => isAround(row, dates));
  const [only] = around;
  if (lost || (!only && isTaken(facts, id))) review("REGISTRATION_DELETED");
  else if (!only) registrationOf.set(id, id);
  else if (around.length === 1 && fits(facts, { contract, row: only })) {
    registrationOf.set(id, only.id);
    plan.attach.push({ contractId: id, registrationId: only.id, byHand: !only.automatic });
  } else review("REGISTRATION_WAITING");
}

/** What was agreed by hand is a term like the contract, and may also come before it. */
function isAround(row: Registration, agreed: Dates): boolean {
  const own = datesOf(row);
  if (follows(own, agreed) || (!row.automatic && follows(agreed, own))) return false;
  return mayOverlap(own, agreed);
}

const isTaken = ({ taken, registrations }: RegistrationFacts, id: string): boolean =>
  taken.includes(id) || registrations.some((row) => row.id === id);

/** The only contract around, and never against the dates that staff agreed. */
function fits(
  { contracts }: RegistrationFacts,
  { contract, row }: { contract: Contract; row: Registration },
): boolean {
  const [own, agreed] = [datesOf(row), datesOf(contract)];
  return (
    isDated(own) &&
    isDated(agreed) &&
    (row.automatic || (own.start === agreed.start && own.end === agreed.end)) &&
    contracts.filter((other) => isAround(row, datesOf(other))).length === 1
  );
}

/** A registration agreed by hand receives classes even before its contract. */
function termsOf({ facts, plan, waiting }: Work): Term[] {
  const attached = new Set(plan.attach.map((row) => row.registrationId));
  return [
    ...facts.contracts,
    ...waiting.filter((row) => !row.automatic && !attached.has(row.id)),
  ].flatMap((row) => {
    const dates = datesOf(row);
    // Terminated by its first day, it was never in force.
    return isDated(dates) && dates.start <= dates.end ? [{ id: row.id, ...dates }] : [];
  });
}

type Wanted = { links: RegistrationPlan["link"]; alone: Map<string, Registration | null> };

function placeStays(work: Work): Wanted {
  const { facts, plan, registrationOf, terms } = work;
  const wanted: Wanted = { links: [], alone: new Map() };
  const settled = new Set(
    facts.links.filter(({ reason }) => reason === null).map((link) => link.enrollmentId),
  );
  for (const stay of facts.stays) {
    if (settled.has(stay.id)) continue;
    // A class that runs through a renewal belongs to both contracts, one after the other.
    const dates = stayTerm(stay);
    const around = terms
      .filter((term) => overlap(term, dates) && !follows(dates, term))
      .toSorted((left, right) => left.start.localeCompare(right.start));
    const doubt = doubtAbout(work, { stay, around });
    if (doubt) {
      plan.pending.push({ kind: "class", id: stay.id, ...doubt });
      continue;
    }
    for (const { id } of around)
      wanted.links.push({
        registrationId: registrationOf.get(id) ?? id,
        enrollmentId: stay.id,
        reason: "IN_TERM",
      });
    if (around.length > 0) continue;
    wanted.alone.set(stay.id, facts.registrations.find((row) => row.id === stay.id) ?? null);
    wanted.links.push({
      registrationId: stay.id,
      enrollmentId: stay.id,
      reason: "CLASS_WITHOUT_CONTRACT",
    });
  }
  return wanted;
}

type Doubt = Pick<RegistrationPending, "reason" | "contracts">;

/** Why a class cannot be placed for certain; null when it can. */
function doubtAbout(
  { facts, registrationOf }: Work,
  { stay, around }: { stay: ClassStay; around: Term[] },
): Doubt | null {
  if (stay.exit !== null && stay.exit < stay.from)
    return { reason: "DATES_REVERSED", contracts: [] };
  const contracts = around
    .map(({ id }) => id)
    .filter((id) => facts.contracts.some((contract) => contract.id === id));
  if (around.some((term, index) => overlapsNext(term, around[index + 1])))
    return { reason: "SIMULTANEOUS_CONTRACTS", contracts };
  const unclear = unclearContracts(facts);
  if (unclear) return unclear;
  if (around.length === 0) return doubtAlone(facts, stay);
  const lost = contracts.filter((id) => !registrationOf.has(id));
  return lost.length > 0 ? { reason: "REGISTRATION_DELETED", contracts: lost } : null;
}

const overlapsNext = (term: Term, next: Term | undefined): boolean =>
  next !== undefined && overlap(term, next) && !follows(next, term);

/** Any class could be of a contract that does not say when it was. */
function unclearContracts({ contracts }: RegistrationFacts): Doubt | null {
  const unclear = contracts.filter((row) => !isDated(datesOf(row)));
  if (unclear.length === 0) return null;
  const reversed = unclear.some((row) => isReversed(row));
  return {
    reason: reversed ? "CONTRACT_DATES_REVERSED" : "CONTRACT_WITHOUT_DATES",
    contracts: unclear.map(({ id }) => id),
  };
}

function doubtAlone(facts: RegistrationFacts, stay: ClassStay): Doubt | null {
  const own = facts.registrations.find((row) => row.id === stay.id);
  const usable = own ? own.automatic && !own.withContract : !facts.taken.includes(stay.id);
  if (!usable) return { reason: "REGISTRATION_DELETED", contracts: [] };
  const awaited = facts.registrations.some(
    (row) =>
      !row.withContract &&
      !row.automatic &&
      !follows(stayTerm(stay), datesOf(row)) &&
      mayOverlap(datesOf(row), stayTerm(stay)),
  );
  return awaited ? { reason: "REGISTRATION_WITHOUT_CLASS", contracts: [] } : null;
}

/** The registration of a class without a contract has the dates of the class. */
function planAlone({ facts, plan }: Work, alone: Wanted["alone"]): void {
  for (const { id, from, exit, periodEnd } of facts.stays) {
    const saved = alone.get(id);
    if (saved === undefined) continue;
    const period = { id, startsOn: from, endsOn: exit ?? periodEnd, endedOn: exit };
    if (!saved)
      plan.create.push({
        ...period,
        contractId: null,
        renewedFromId: null,
        reason: "CLASS_WITHOUT_CONTRACT",
      });
    else if (!samePeriod(saved, period))
      plan.update.push({ ...period, renewedFromId: saved.renewedFromId });
  }
}

function planPeriods(work: Work, { alone }: Wanted): void {
  const { facts, plan, waiting, registrationOf } = work;
  const renewed = ({ renewedFromId }: Contract): string | null =>
    (renewedFromId && registrationOf.get(renewedFromId)) || null;
  planAlone(work, alone);
  for (const contract of facts.contracts) {
    const id = registrationOf.get(contract.id);
    const saved = facts.registrations.find((row) => row.id === id);
    const renewedFromId = renewed(contract);
    if (id && !saved)
      plan.create.push({
        id,
        contractId: id,
        startsOn: null,
        endsOn: null,
        endedOn: null,
        renewedFromId,
        reason: "CONTRACT",
      });
    else if (saved && awaitsRenewal(saved) && renewedFromId)
      plan.update.push({ ...periodOf(saved), renewedFromId });
  }
  plan.drop = facts.registrations
    .filter((row) => !row.withContract && !waiting.includes(row) && !alone.has(row.id))
    .map(({ id }) => id);
}

const periodOf = ({ id, startsOn, endsOn, endedOn, renewedFromId }: Registration): Period => ({
  id,
  startsOn,
  endsOn,
  endedOn,
  renewedFromId,
});
const awaitsRenewal = (row: Registration): boolean =>
  row.automatic && !row.edited && row.renewedFromId === null;
const samePeriod = (left: Registration, right: Omit<Period, "renewedFromId">): boolean =>
  left.startsOn === right.startsOn &&
  left.endsOn === right.endsOn &&
  left.endedOn === right.endedOn;

const key = ({ registrationId, enrollmentId }: Link): string => `${registrationId} ${enrollmentId}`;

function planLinks({ facts, plan }: Work, { links }: Wanted): void {
  const saved = new Set(facts.links.map((link) => key(link)));
  const wanted = new Set(links.map((link) => key(link)));
  plan.link = links.filter((link) => !saved.has(key(link)));
  plan.unlink = facts.links
    .filter((link) => link.reason !== null && !wanted.has(key(link)))
    .map(({ registrationId, enrollmentId }) => ({ registrationId, enrollmentId }));
}
