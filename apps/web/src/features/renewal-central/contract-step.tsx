"use client";

import type { ReactElement } from "react";

import { ContinuityAction } from "~/features/continuity/continuity-action";
import { useStaffAccess } from "~/lib/staff-access-context";
import type { Person } from "./model";

/** The class, the books and the contract of this person, in the conversation the record opens. */
export function ContractStep({ person }: { person: Person }): ReactElement | null {
  const contracts = useStaffAccess().can("contracts-receivables");
  const settled = person.exit !== null || person.finishing === "done";
  if (!contracts || settled || (person.entry && person.finance)) return null;
  return <ContinuityAction studentId={person.studentId} />;
}
