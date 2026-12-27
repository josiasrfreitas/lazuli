import { planRegistrations, type RegistrationPending } from "@lazuli/domain/registration-links";
import type { ContractRow, LedgerRows, RegistrationRow, StayRow } from "./student-ledger-query.js";

export type LinkedRows = LedgerRows & {
  /** Classes with no contract at all, whose own enrollment nobody saved yet. */
  alone: StayRow[];
  pending: RegistrationPending[];
  risky: Set<string>;
};

const linkedTo = (
  links: { registrationId: string; enrollmentId: string }[],
  { id }: StayRow,
): string[] =>
  links.filter(({ enrollmentId }) => enrollmentId === id).map((link) => link.registrationId);

/**
 * The rows as they are once contracts, classes and registrations are linked. Reading and writing
 * ask the same function, so the page never shows a link that a save or the script would not make,
 * and what one of them leaves for a person to decide is what the other says is pending.
 */
export function linkedRows(rows: LedgerRows): LinkedRows {
  const plan = planRegistrations(rows.linking);
  const contractOf = new Map(
    plan.attach.map((row) => [row.contractId, row.registrationId] as const),
  );
  const contract = (row: ContractRow): ContractRow => ({
    ...row,
    registrationId: contractOf.get(row.id) ?? row.registrationId,
  });
  const dropped = new Set(plan.drop);
  const undated = new Set(
    plan.attach.filter(({ byHand }) => !byHand).map(({ registrationId }) => registrationId),
  );
  const registration = (row: RegistrationRow): RegistrationRow => ({
    ...row,
    ...plan.update.find(({ id }) => id === row.id),
    ...(undated.has(row.id) ? { startsOn: null, endsOn: null, endedOn: null } : {}),
  });
  const stay = (row: StayRow): StayRow => {
    const gone = new Set(linkedTo(plan.unlink, row));
    const made = linkedTo(plan.link, row);
    return {
      ...row,
      registrationIds: [...row.registrationIds.filter((id) => !gone.has(id)), ...made],
    };
  };
  const stays = rows.stays.map((row) => stay(row));
  const created = new Set(
    plan.create.filter(({ contractId }) => contractId === null).map(({ id }) => id),
  );
  return {
    ...rows,
    contracts: rows.contracts.map((row) => contract(row)),
    registrations: rows.registrations
      .filter(({ id }) => !dropped.has(id))
      .map((row) => registration(row)),
    stays,
    alone: stays.filter(({ id }) => created.has(id)),
    pending: plan.pending,
    risky: new Set([
      ...plan.raise,
      ...rows.registrations.filter(({ risk }) => risk).map(({ id }) => id),
    ]),
  };
}
