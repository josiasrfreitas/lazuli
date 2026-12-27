type Term = { id: string; start: string; end: string };
type ClassStay = { id: string; from: string; to: string };

/**
 * Which contracts a class belongs to when nobody linked them. Nothing is guessed: contracts at the
 * same time leave the class without a link, and the reason says so.
 */
export type ClassLink = {
  stayId: string;
  contractIds: string[];
  reason: "IN_TERM" | "NO_CONTRACT" | "SIMULTANEOUS_CONTRACTS";
};

const overlap = (left: Omit<Term, "id">, right: Omit<Term, "id">): boolean =>
  left.start <= right.end && left.end >= right.start;

/** A class that runs through a renewal belongs to both contracts, one after the other. */
export function linkClasses(input: {
  contracts: readonly Term[];
  stays: readonly ClassStay[];
}): ClassLink[] {
  return input.stays.map((stay): ClassLink => {
    const found = input.contracts
      .filter((contract) => overlap(contract, { start: stay.from, end: stay.to }))
      .toSorted((left, right) => left.start.localeCompare(right.start));
    if (found.length === 0) return { stayId: stay.id, contractIds: [], reason: "NO_CONTRACT" };
    const simultaneous = found.some((contract, index) => {
      const next = found[index + 1];
      return next !== undefined && overlap(contract, next);
    });
    if (simultaneous) return { stayId: stay.id, contractIds: [], reason: "SIMULTANEOUS_CONTRACTS" };
    return { stayId: stay.id, contractIds: found.map(({ id }) => id), reason: "IN_TERM" };
  });
}

type Dates = { start: string | null; end: string | null };
export type RegistrationFacts = {
  contracts: ({
    id: string;
    registrationId: string | null;
    /** Its registration was deleted, which is for a person to look at. */
    lost: boolean;
    renewedFromId: string | null;
  } & Dates)[];
  /** "to" is the last day known: the exit, or the end of the class's period. */
  stays: (ClassStay & { exit: string | null })[];
  /** Only the live ones; "taken" has the ids of the deleted. */
  registrations: {
    id: string;
    startsOn: string | null;
    endsOn: string | null;
    endedOn: string | null;
    renewedFromId: string | null;
    automatic: boolean;
    withContract: boolean;
    /** Something rests on it: a risk, a charge, a renewal or an edit by staff. */
    inUse: boolean;
    edited: boolean;
  }[];
  /** Without a reason, staff made the link. */
  links: { registrationId: string; enrollmentId: string; reason: string | null }[];
  taken: string[];
};
type Registration = RegistrationFacts["registrations"][number];
type Contract = RegistrationFacts["contracts"][number];
type Period = Pick<Registration, "id" | "startsOn" | "endsOn" | "endedOn" | "renewedFromId">;
type Link = { registrationId: string; enrollmentId: string };
export type RegistrationPlan = {
  create: (Period & { contractId: string | null; reason: string })[];
  /** Contracts that arrived for a registration that was waiting for one. */
  attach: { contractId: string; registrationId: string }[];
  update: Period[];
  drop: string[];
  link: (Link & { reason: string })[];
  unlink: Link[];
  /** What is not certain stays as it is, for a person to decide. */
  pending: { kind: "class" | "contract"; id: string; reason: string; contracts: string[] }[];
};
type Work = {
  facts: RegistrationFacts;
  plan: RegistrationPlan;
  /** Registrations without a contract that are not merely the shadow of a class. */
  waiting: Registration[];
  registrationOf: Map<string, string>;
  terms: Term[];
};

const datesOf = ({ startsOn, endsOn, endedOn }: Registration): Dates => ({
  start: startsOn,
  end: endedOn ?? endsOn,
});
const isDated = (dates: Dates): dates is { start: string; end: string } =>
  dates.start !== null && dates.end !== null;
/** A missing date could be any date. */
const mayOverlap = (left: Dates, right: Dates): boolean =>
  (!left.start || !right.end || left.start <= right.end) &&
  (!left.end || !right.start || left.end >= right.start);

/**
 * What the registrations of one student should be, from the contracts and classes on record, as a
 * difference from what is saved. Applied after any change, it leaves the same as from scratch,
 * except for what staff did, which it never takes back.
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
  };
  const byHand = new Set(
    facts.links.filter(({ reason }) => reason === null).map((link) => link.registrationId),
  );
  const waiting = facts.registrations.filter(
    (row) => !row.withContract && (!row.automatic || row.inUse || byHand.has(row.id)),
  );
  const work: Work = { facts, plan, waiting, registrationOf: new Map(), terms: [] };
  for (const contract of facts.contracts) placeContract(work, contract);
  work.terms = termsOf(work);
  const wanted = placeStays(work);
  planPeriods(work, wanted);
  planLinks(work, wanted);
  return plan;
}

function placeContract({ facts, plan, waiting, registrationOf }: Work, contract: Contract): void {
  const { id, registrationId, lost } = contract;
  if (registrationId) {
    registrationOf.set(id, registrationId);
    return;
  }
  const around = waiting.filter((row) => mayOverlap(datesOf(row), contract));
  const [only] = around;
  if (lost || (!only && isTaken(facts, id)))
    plan.pending.push({ kind: "contract", id, reason: "REGISTRATION_DELETED", contracts: [] });
  else if (!only) registrationOf.set(id, id);
  else if (around.length === 1 && isTheOnlyContract(facts, { contract, row: only })) {
    registrationOf.set(id, only.id);
    plan.attach.push({ contractId: id, registrationId: only.id });
  } else plan.pending.push({ kind: "contract", id, reason: "REGISTRATION_WAITING", contracts: [] });
}

const isTaken = ({ taken, registrations }: RegistrationFacts, id: string): boolean =>
  taken.includes(id) || registrations.some((row) => row.id === id);

function isTheOnlyContract(
  { contracts }: RegistrationFacts,
  { contract, row }: { contract: Contract; row: Registration },
): boolean {
  const dates = datesOf(row);
  return (
    isDated(dates) &&
    isDated(contract) &&
    contracts.filter((other) => mayOverlap(dates, other)).length === 1
  );
}

/** A registration agreed by hand receives classes even before its contract. */
function termsOf({ facts, plan, waiting }: Work): Term[] {
  const attached = new Set(plan.attach.map((row) => row.registrationId));
  return [
    ...facts.contracts.map(({ id, start, end }) => ({ id, start, end })),
    ...waiting
      .filter((row) => !row.automatic && !attached.has(row.id))
      .map((row) => ({ id: row.id, ...datesOf(row) })),
  ].flatMap(({ id, start, end }) => (start && end ? [{ id, start, end }] : []));
}

type Wanted = { links: RegistrationPlan["link"]; alone: Map<string, Registration | null> };

function placeStays(work: Work): Wanted {
  const { facts, plan, registrationOf, terms } = work;
  const wanted: Wanted = { links: [], alone: new Map() };
  const settled = new Set(
    facts.links.filter(({ reason }) => reason === null).map((link) => link.enrollmentId),
  );
  const stays = facts.stays.filter(({ id }) => !settled.has(id));
  for (const [index, link] of linkClasses({ contracts: terms, stays }).entries()) {
    const stay = stays[index]!;
    const doubt = doubtAbout(work, { stay, link });
    if (doubt) {
      plan.pending.push({ kind: "class", id: stay.id, ...doubt });
      continue;
    }
    for (const id of link.contractIds)
      wanted.links.push({
        registrationId: registrationOf.get(id) ?? id,
        enrollmentId: stay.id,
        reason: "IN_TERM",
      });
    if (link.contractIds.length > 0) continue;
    wanted.alone.set(stay.id, facts.registrations.find((row) => row.id === stay.id) ?? null);
    wanted.links.push({
      registrationId: stay.id,
      enrollmentId: stay.id,
      reason: "CLASS_WITHOUT_CONTRACT",
    });
  }
  return wanted;
}

type Doubt = { reason: string; contracts: string[] };

/** Why a class cannot be placed for certain; null when it can. */
function doubtAbout(
  { facts, registrationOf, terms }: Work,
  { stay, link }: { stay: ClassStay; link: ClassLink },
): Doubt | null {
  const contracts = new Set(facts.contracts.map(({ id }) => id));
  if (link.reason === "SIMULTANEOUS_CONTRACTS") {
    const around = terms.filter((term) => overlap(term, { start: stay.from, end: stay.to }));
    return {
      reason: link.reason,
      contracts: around.map(({ id }) => id).filter((id) => contracts.has(id)),
    };
  }
  const undated = facts.contracts.filter((contract) => !isDated(contract)).map(({ id }) => id);
  if (undated.length > 0) return { reason: "CONTRACT_WITHOUT_DATES", contracts: undated };
  if (link.contractIds.length === 0) return doubtAlone({ facts, stay });
  const lost = link.contractIds.filter((id) => contracts.has(id) && !registrationOf.has(id));
  return lost.length > 0 ? { reason: "REGISTRATION_DELETED", contracts: lost } : null;
}

function doubtAlone({ facts, stay }: { facts: RegistrationFacts; stay: ClassStay }): Doubt | null {
  const own = facts.registrations.find((row) => row.id === stay.id);
  const usable = own ? own.automatic && !own.withContract : !facts.taken.includes(stay.id);
  if (!usable) return { reason: "REGISTRATION_DELETED", contracts: [] };
  if (stay.to < stay.from) return { reason: "DATES_REVERSED", contracts: [] };
  const awaited = facts.registrations.some(
    (row) =>
      !row.withContract &&
      !row.automatic &&
      mayOverlap(datesOf(row), { start: stay.from, end: stay.to }),
  );
  return awaited ? { reason: "REGISTRATION_WITHOUT_CLASS", contracts: [] } : null;
}

/** The registration of a class without a contract has the dates of the class. */
function planAlone({ facts, plan }: Work, alone: Wanted["alone"]): void {
  for (const stay of facts.stays) {
    const saved = alone.get(stay.id);
    if (saved === undefined) continue;
    const period = { id: stay.id, startsOn: stay.from, endsOn: stay.to, endedOn: stay.exit };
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
      plan.update.push({ ...saved, renewedFromId });
  }
  plan.drop = facts.registrations
    .filter((row) => !row.withContract && !waiting.includes(row) && !alone.has(row.id))
    .map(({ id }) => id);
}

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
