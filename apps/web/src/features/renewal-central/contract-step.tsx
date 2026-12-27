"use client";

import type { ReactElement } from "react";

import { ContinuityAction } from "~/features/continuity/continuity-action";
import { useStaffAccess } from "~/lib/staff-access-context";
import { personHref, useLocation } from "./location";
import type { Person } from "./model";

/** The contract that is missing, in the conversation the record opens; the class is confirmed above. */
export function ContractStep({ person }: { person: Person }): ReactElement | null {
  const contracts = useStaffAccess().can("contracts-receivables");
  const { semester, filter, view, list } = useLocation();
  const settled = person.exit !== null || person.finishing === "done";
  if (!contracts || settled || (person.entry && person.finance)) return null;
  const back = personHref(person.id, { semester, filter, view, list: list ?? undefined });
  return <ContinuityAction back={back} contractOnly studentId={person.studentId} />;
}
