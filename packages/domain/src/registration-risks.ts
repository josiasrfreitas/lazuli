import { lastDay } from "@lazuli/domain/registration-dates";
import type { RegistrationFacts, RegistrationPlan } from "@lazuli/domain/registration-links";

/** "enrollmentId" is the class it comes from; "risk" is a risk not on any registration yet. */
export type OpenPlacement = { id: string; enrollmentId: string | null; risk: boolean };
export type RiskPlan = {
  /** Registrations that take the risk open on a proposal. */
  raise: string[];
  /** Proposals that hand their risk over, or take it back when the registration leaves. */
  flags: { placementId: string; active: boolean }[];
};
type Registration = RegistrationFacts["registrations"][number];
type Period = Pick<Registration, "startsOn" | "endsOn" | "endedOn">;
type State = {
  today: string;
  periods: ({ id: string } & Period)[];
  links: { registrationId: string; enrollmentId: string }[];
};

/**
 * The registrations a proposal speaks of, as `placementRegistrations` of the database reads them:
 * the latest one of its class, or every current one. More than one means it is not certain.
 */
function spokenOf({ today, periods, links }: State, { enrollmentId }: OpenPlacement): string[] {
  const linked = periods.filter(({ id }) =>
    links.some((link) => link.registrationId === id && link.enrollmentId === enrollmentId),
  );
  const [latest] = linked.toSorted(
    (left, right) =>
      (right.startsOn ?? "").localeCompare(left.startsOn ?? "") || left.id.localeCompare(right.id),
  );
  if (latest) return [latest.id];
  return periods.filter((period) => (lastDay(period) ?? today) >= today).map(({ id }) => id);
}

/** The contract says the period of its registration. */
function saved(facts: RegistrationFacts): State {
  return {
    today: facts.today,
    links: facts.links,
    periods: facts.registrations.map((row) => ({
      ...(facts.contracts.find((contract) => contract.registrationId === row.id) ?? row),
      id: row.id,
    })),
  };
}

function planned(facts: RegistrationFacts, plan: Omit<RegistrationPlan, keyof RiskPlan>): State {
  const { create, attach, update, drop, link, unlink } = plan;
  const contractOf = new Map([
    ...facts.contracts.map((row) => [row.registrationId, row] as const),
    ...[...create.map(({ id, contractId }) => ({ registrationId: id, contractId })), ...attach].map(
      ({ registrationId, contractId }) =>
        [registrationId, facts.contracts.find(({ id }) => id === contractId)] as const,
    ),
  ]);
  const left = facts.registrations
    .filter(({ id }) => !drop.includes(id))
    .map((row) => update.find(({ id }) => id === row.id) ?? row);
  return {
    today: facts.today,
    periods: [...left, ...create].map((row) => ({
      ...(contractOf.get(row.id) ?? row),
      id: row.id,
    })),
    links: [
      ...facts.links.filter(
        (row) =>
          !drop.includes(row.registrationId) &&
          !unlink.some(
            (gone) =>
              gone.registrationId === row.registrationId && gone.enrollmentId === row.enrollmentId,
          ),
      ),
      ...link,
    ],
  };
}

const isAlone = (ids: string[], id: string): boolean => ids.length === 1 && ids[0] === id;

/** A risk that no proposal would take back keeps its registration on record. */
export function restsOnRisk(facts: RegistrationFacts, row: Registration): boolean {
  const state = saved(facts);
  return row.risk && !facts.placements.some((place) => isAlone(spokenOf(state, place), row.id));
}

/** The risk goes to the registration as soon as one is certain, and is never lost on the way. */
export function planRisks(
  facts: RegistrationFacts,
  plan: Omit<RegistrationPlan, keyof RiskPlan>,
): RiskPlan {
  const [before, after] = [saved(facts), planned(facts, plan)];
  const leaving = facts.registrations.filter(({ id, risk }) => risk && plan.drop.includes(id));
  const raised = new Set<string>();
  const flags: RiskPlan["flags"] = [];
  for (const place of facts.placements) {
    const spoken = spokenOf(before, place);
    if (!place.risk && !leaving.some(({ id }) => isAlone(spoken, id))) continue;
    const now = spokenOf(after, place);
    const [certain] = now;
    if (now.length === 1 && certain) raised.add(certain);
    const active = now.length !== 1;
    if (active !== place.risk) flags.push({ placementId: place.id, active });
  }
  const known = new Set(facts.registrations.filter(({ risk }) => risk).map(({ id }) => id));
  return { raise: [...raised].filter((id) => !known.has(id)), flags };
}
